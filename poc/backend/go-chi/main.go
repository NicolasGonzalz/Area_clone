package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"strconv"
	"time"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/getkin/kin-openapi/openapi3filter"
	"github.com/getkin/kin-openapi/routers"
	"github.com/getkin/kin-openapi/routers/gorillamux"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/sync/errgroup"
)

type Node struct {
	Service string `json:"service"`
	Action  string `json:"action"`
}

type Definition struct {
	Trigger Node   `json:"trigger"`
	Steps   []Node `json:"steps"`
}

type WorkflowCreate struct {
	Name string `json:"name"`
	Definition
}

type Workflow struct {
	ID string `json:"id"`
	WorkflowCreate
}

type server struct {
	pool    *pgxpool.Pool
	mockURL string
	client  *http.Client
}

func mustEnv(name string) string {
	value := os.Getenv(name)
	if value == "" {
		log.Fatalf("%s manquant", name)
	}
	return value
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(body)
}

func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}

// Chaque requête est validée contre openapi.yaml avant d'atteindre son handler.
func validateAgainst(router routers.Router) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			route, pathParams, err := router.FindRoute(r)
			if err != nil {
				writeError(w, http.StatusNotFound, "not_found")
				return
			}
			input := &openapi3filter.RequestValidationInput{Request: r, PathParams: pathParams, Route: route}
			if err := openapi3filter.ValidateRequest(r.Context(), input); err != nil {
				writeError(w, http.StatusBadRequest, err.Error())
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func (s *server) createWorkflow(w http.ResponseWriter, r *http.Request) {
	var body WorkflowCreate
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	var id string
	err := s.pool.QueryRow(r.Context(),
		"INSERT INTO workflows (name, definition) VALUES ($1, $2) RETURNING id::text",
		body.Name, body.Definition).Scan(&id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "database_error")
		log.Print(err)
		return
	}
	writeJSON(w, http.StatusCreated, Workflow{ID: id, WorkflowCreate: body})
}

func (s *server) getWorkflow(w http.ResponseWriter, r *http.Request) {
	workflow := Workflow{ID: chi.URLParam(r, "id")}
	err := s.pool.QueryRow(r.Context(),
		"SELECT name, definition FROM workflows WHERE id = $1", workflow.ID).
		Scan(&workflow.Name, &workflow.Definition)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "database_error")
		log.Print(err)
		return
	}
	writeJSON(w, http.StatusOK, workflow)
}

func (s *server) callMock(ctx context.Context) error {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, s.mockURL, nil)
	if err != nil {
		return err
	}
	response, err := s.client.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("mock a répondu %d", response.StatusCode)
	}
	_, err = io.Copy(io.Discard, response.Body)
	return err
}

func (s *server) fanout(w http.ResponseWriter, r *http.Request) {
	// n est déjà validé (entier, 1..1000) par le middleware.
	n, _ := strconv.Atoi(r.URL.Query().Get("n"))
	start := time.Now()
	group, ctx := errgroup.WithContext(r.Context())
	for range n {
		group.Go(func() error { return s.callMock(ctx) })
	}
	if err := group.Wait(); err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]int{"n": n, "ms": int(time.Since(start).Milliseconds())})
}

func main() {
	ctx := context.Background()

	loader := openapi3.NewLoader()
	doc, err := loader.LoadFromFile(mustEnv("OPENAPI_PATH"))
	if err != nil {
		log.Fatal(err)
	}
	if err := doc.Validate(ctx); err != nil {
		log.Fatal(err)
	}
	doc.Servers = nil // accepte n'importe quel hôte:port
	router, err := gorillamux.NewRouter(doc)
	if err != nil {
		log.Fatal(err)
	}

	pool, err := pgxpool.New(ctx, mustEnv("DATABASE_URL"))
	if err != nil {
		log.Fatal(err)
	}
	s := &server{pool: pool, mockURL: mustEnv("MOCK_URL"), client: &http.Client{}}

	r := chi.NewRouter()
	r.Use(validateAgainst(router))
	r.Get("/health", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	r.Post("/workflows", s.createWorkflow)
	r.Get("/workflows/{id}", s.getWorkflow)
	r.Get("/fanout", s.fanout)
	log.Fatal(http.ListenAndServe(":3000", r))
}
