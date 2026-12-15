.PHONY: dev swarm-up swarm-down swarm-ps

SWARM_COMPOSE := agent-swarm/runtime/docker-compose.yml
SWARM_ENV := agent-swarm/runtime/.env

dev: swarm-up

swarm-up:
	docker compose -f $(SWARM_COMPOSE) --env-file $(SWARM_ENV) up -d

swarm-down:
	docker compose -f $(SWARM_COMPOSE) --env-file $(SWARM_ENV) down

swarm-ps:
	docker compose -f $(SWARM_COMPOSE) --env-file $(SWARM_ENV) ps
