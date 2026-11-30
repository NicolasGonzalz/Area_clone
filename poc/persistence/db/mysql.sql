-- Même schéma que postgres.sql, en dialecte MySQL (InnoDB).
CREATE TABLE jobs (
  id int AUTO_INCREMENT PRIMARY KEY,
  status varchar(20) NOT NULL,
  processed_count int NOT NULL DEFAULT 0,
  INDEX jobs_status_id (status, id)
) ENGINE = InnoDB;

CREATE TABLE trigger_events (
  id bigint AUTO_INCREMENT PRIMARY KEY,
  workflow_id int NOT NULL,
  external_id varchar(100) NOT NULL,
  UNIQUE KEY workflow_external (workflow_id, external_id)
) ENGINE = InnoDB;
CREATE TABLE runs (id bigint AUTO_INCREMENT PRIMARY KEY, workflow_id int NOT NULL, external_id varchar(100) NOT NULL) ENGINE = InnoDB;

CREATE TABLE trigger_events_naive (id bigint AUTO_INCREMENT PRIMARY KEY, workflow_id int NOT NULL, external_id varchar(100) NOT NULL) ENGINE = InnoDB;
CREATE TABLE runs_naive (id bigint AUTO_INCREMENT PRIMARY KEY, workflow_id int NOT NULL, external_id varchar(100) NOT NULL) ENGINE = InnoDB;

CREATE TABLE users (username varchar(100) PRIMARY KEY, password varchar(100) NOT NULL) ENGINE = InnoDB;
