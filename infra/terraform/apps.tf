# =================================================================================================
# Container Apps: 6 microservicios con ingress INTERNO (puerto 8000) + gateway con ingress EXTERNO.
#
# Secretos: cada app declara solo sus secretos como referencias a Key Vault (versionless, así una
# rotación se toma en el siguiente reinicio) que se leen con la identidad administrada; el valor
# nunca aparece en la definición de la app. Después se exponen como variables de entorno.
#
# Redis: va como SIDECAR dentro de la app catalog (único servicio que lo usa, CONTRATOS §2).
#   - Comparte la red del pod: escucha solo en 127.0.0.1, inalcanzable para otras apps.
#   - Obliga a catalog a 1 réplica: con 2 réplicas habría 2 Redis distintos y los locks
#     SET NX EX (RF-44) dejarían de ser exclusivos y el pub/sub del mapa (RF-47) no llegaría a todos.
#   - Es efímero: si la réplica se reinicia se pierden locks (TTL ≤ 10 min) y la tarea de expiración
#     de M2 regresa esos asientos a DISPONIBLE. Aceptable para el proyecto.
#   - Alternativas descartadas: Azure Cache for Redis (≈ 16 USD/mes y ~20 min para crear/destruir,
#     rompe el ciclo desplegar/quitar) y Redis como app aparte (requiere ingress TCP con VNet propia).
#
# Réplicas máximas = 1 en los servicios: evita carreras al generar la PKI (M1) o la llave de firma
# (M4) en el primer arranque y en el encadenamiento de la bitácora (M6). Sobra para la demo.
# =================================================================================================

resource "azurerm_container_app" "svc" {
  for_each = toset(local.service_names)

  name                         = local.app_name[each.key]
  container_app_environment_id = azurerm_container_app_environment.this.id
  workload_profile_name        = "Consumption"
  resource_group_name          = azurerm_resource_group.this.name
  revision_mode                = "Single"
  tags                         = merge(local.tags, { modulo = local.modulo[each.key] })

  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.apps.id]
  }

  registry {
    server   = azurerm_container_registry.this.login_server
    identity = azurerm_user_assigned_identity.apps.id
  }

  dynamic "secret" {
    for_each = local.app_secret_names[each.key]
    content {
      name                = secret.value
      key_vault_secret_id = azurerm_key_vault_secret.this[secret.value].versionless_id
      identity            = azurerm_user_assigned_identity.apps.id
    }
  }

  ingress {
    # Solo accesible dentro del entorno (gateway y otros servicios). HTTP plano permitido: sin
    # allow_insecure_connections el ingress interno responde 301 a HTTPS y httpx
    # (boletos_common.http) no sigue redirecciones. La llamada sigue autenticada con X-Internal-Key.
    external_enabled           = false
    target_port                = 8000
    transport                  = "auto"
    allow_insecure_connections = true

    traffic_weight {
      latest_revision = true
      percentage      = 100
    }
  }

  template {
    min_replicas = var.always_on ? 1 : local.min_replicas[each.key]
    max_replicas = 1

    container {
      name   = each.key
      image  = "${azurerm_container_registry.this.login_server}/boletos-${each.key}:${var.image_tag}"
      cpu    = 0.25
      memory = "0.5Gi"

      dynamic "env" {
        for_each = merge(local.common_env, each.key == "catalog" ? { LOCK_TTL_SECONDS = tostring(var.lock_ttl_seconds) } : {})
        content {
          name  = env.key
          value = env.value
        }
      }

      dynamic "env" {
        for_each = local.app_secret_refs[each.key]
        content {
          name        = env.key
          secret_name = env.value
        }
      }

      # Hasta 100 s para arrancar (create_all, PKI, CSR de M4 a M1 con reintentos).
      startup_probe {
        transport               = "HTTP"
        port                    = 8000
        path                    = "/health"
        interval_seconds        = 10
        timeout                 = 3
        failure_count_threshold = 10
      }

      readiness_probe {
        transport               = "HTTP"
        port                    = 8000
        path                    = "/health"
        interval_seconds        = 10
        timeout                 = 3
        failure_count_threshold = 3
      }

      liveness_probe {
        transport               = "HTTP"
        port                    = 8000
        path                    = "/health"
        interval_seconds        = 15
        timeout                 = 3
        failure_count_threshold = 5
      }
    }

    # Sidecar Redis solo en catalog (ver justificación arriba). Imagen importada a ACR por
    # azure-up.sh para no depender de los límites de descarga de Docker Hub.
    dynamic "container" {
      for_each = each.key == "catalog" ? ["redis"] : []
      content {
        # docker-entrypoint.sh baja privilegios al usuario redis; sin persistencia (locks con TTL).
        name   = "redis"
        image  = "${azurerm_container_registry.this.login_server}/redis:7-alpine"
        cpu    = 0.25
        memory = "0.5Gi"
        args   = ["sh", "-c", "exec docker-entrypoint.sh redis-server --bind 127.0.0.1 --port 6379 --save '' --appendonly no --requirepass \"$REDIS_PASSWORD\""]

        env {
          name        = "REDIS_PASSWORD"
          secret_name = "redis-password"
        }
      }
    }
  }

  # Los permisos deben existir antes de la primera revisión (descarga de imagen y lectura de
  # secretos), y la base de datos antes de que el servicio arranque.
  depends_on = [
    azurerm_role_assignment.apps_acr_pull,
    azurerm_role_assignment.apps_kv_secrets_user,
    azurerm_postgresql_flexible_server_database.svc,
    azurerm_postgresql_flexible_server_firewall_rule.azure_services,
    azurerm_postgresql_flexible_server_configuration.require_ssl,
  ]
}

# ------------------------------------------------------------------ Gateway (nginx + SPA)
# Único punto público. Azure le da HTTPS con certificado administrado en
# https://<prefix>-gateway.<dominio-del-entorno>; HTTP se redirige a HTTPS.
resource "azurerm_container_app" "gateway" {
  name                         = local.app_name["gateway"]
  container_app_environment_id = azurerm_container_app_environment.this.id
  workload_profile_name        = "Consumption"
  resource_group_name          = azurerm_resource_group.this.name
  revision_mode                = "Single"
  tags                         = merge(local.tags, { modulo = "gateway" })

  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.apps.id]
  }

  registry {
    server   = azurerm_container_registry.this.login_server
    identity = azurerm_user_assigned_identity.apps.id
  }

  ingress {
    external_enabled           = true
    target_port                = 8080
    transport                  = "auto" # HTTP/1.1 con Upgrade para el WebSocket del mapa
    allow_insecure_connections = false

    traffic_weight {
      latest_revision = true
      percentage      = 100
    }
  }

  template {
    min_replicas = var.always_on ? max(1, var.gateway_min_replicas) : var.gateway_min_replicas
    max_replicas = 2

    container {
      name   = "gateway"
      image  = "${azurerm_container_registry.this.login_server}/boletos-gateway:${var.image_tag}"
      cpu    = 0.25
      memory = "0.5Gi"

      # nginx resuelve estos nombres en cada petición, así que el gateway no depende de que
      # los servicios ya existan para arrancar.
      dynamic "env" {
        for_each = { for s in local.service_names : "${upper(s)}_URL" => local.service_url[s] }
        content {
          name  = env.key
          value = env.value
        }
      }

      startup_probe {
        transport               = "HTTP"
        port                    = 8080
        path                    = "/healthz"
        interval_seconds        = 5
        timeout                 = 3
        failure_count_threshold = 10
      }

      readiness_probe {
        transport               = "HTTP"
        port                    = 8080
        path                    = "/healthz"
        interval_seconds        = 10
        timeout                 = 3
        failure_count_threshold = 3
      }

      liveness_probe {
        transport               = "HTTP"
        port                    = 8080
        path                    = "/healthz"
        interval_seconds        = 15
        timeout                 = 3
        failure_count_threshold = 5
      }
    }
  }

  depends_on = [azurerm_role_assignment.apps_acr_pull]
}
