package com.area.poc

import android.content.Context
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URL

private const val PREFS = "settings"
private const val KEY_SERVER = "server_url"
private const val DEFAULT_SERVER = "http://10.0.2.2:3001" // PoC back-end Fastify vu depuis l'émulateur

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme {
                Surface(Modifier.fillMaxSize()) { HealthScreen() }
            }
        }
    }
}

private sealed interface Status {
    data object Idle : Status
    data object Loading : Status
    data class Ok(val code: Int) : Status
    data class Error(val message: String) : Status
}

/** GET {server}/health, exécuté hors du thread UI, avec des délais bornés. */
private suspend fun checkHealth(server: String): Status = withContext(Dispatchers.IO) {
    try {
        val conn = URL(server.trimEnd('/') + "/health").openConnection() as HttpURLConnection
        conn.connectTimeout = 3000
        conn.readTimeout = 3000
        try {
            val code = conn.responseCode
            if (code in 200..299) Status.Ok(code) else Status.Error("HTTP $code")
        } finally {
            conn.disconnect()
        }
    } catch (e: Exception) {
        Status.Error(e.javaClass.simpleName + (e.message?.let { ": $it" } ?: ""))
    }
}

@Composable
private fun HealthScreen() {
    val prefs = LocalContext.current.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    var server by remember { mutableStateOf(prefs.getString(KEY_SERVER, DEFAULT_SERVER)!!) }
    var status by remember { mutableStateOf<Status>(Status.Idle) }
    val scope = rememberCoroutineScope()

    Column(
        modifier = Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        // Le label du champ est lu par TalkBack : pas besoin de contentDescription en plus.
        OutlinedTextField(
            value = server,
            onValueChange = { server = it },
            label = { Text(stringResource(R.string.server_label)) },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
            modifier = Modifier.fillMaxWidth(),
        )
        Button(
            onClick = {
                prefs.edit().putString(KEY_SERVER, server).apply()
                status = Status.Loading
                scope.launch { status = checkHealth(server) }
            },
            enabled = status != Status.Loading,
            modifier = Modifier.fillMaxWidth(),
        ) { Text(stringResource(R.string.check_button)) }

        val text = when (val s = status) {
            Status.Idle -> stringResource(R.string.status_idle)
            Status.Loading -> stringResource(R.string.status_loading)
            is Status.Ok -> stringResource(R.string.status_ok, s.code)
            is Status.Error -> stringResource(R.string.status_error, s.message)
        }
        // liveRegion : TalkBack annonce le nouveau statut sans que l'utilisateur ait à naviguer dessus.
        Text(text, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
    }
}
