# Minecraft ↔ Discord Tickets

A bilingual (English / Italian) Discord ticket bot that can mirror every ticket into a Minecraft server, so players and staff answer from either side.

[Leggi in italiano](README.it.md)

## Features

- Public panel: the user picks a language, then a category from a private menu
- One private channel per ticket, with per-category staff roles
- Claim, close, reopen and delete buttons, plus slash commands
- HTML transcripts saved locally and sent to a log channel
- Optional **game bridge**: tickets and replies stay in sync with a Minecraft server over a signed HTTP API

## Quick start

Requires Node.js 24.17 or newer and a Discord application with the **Message Content** privileged intent.

```bash
npm ci
cp .env.example .env   # set DISCORD_TOKEN and GUILD_ID
npm start
```

Invite the bot with the `bot` and `applications.commands` scopes, then run `/ticket-setup` and `/ticket-panel` in your server.

## Commands

| Command | Who | What it does |
|---|---|---|
| `/ticket-setup` | Admins | Creates the staff role, category and log channel |
| `/ticket-panel` | Admins | Publishes the public panel |
| `/ticket info`, `close`, `transcript` | Author or staff | Manage your ticket |
| `/ticket claim`, `reopen`, `add`, `remove`, `rename`, `delete` | Staff | Handle tickets |

## Configuration

Edit `config.json` for the brand, panel colors, limits and categories; texts live in `locales/`. Restart the bot after changes.

## Game bridge

Off by default; set `GAME_BRIDGE=on` to enable it. The bot does **not** include the game plugin: your server has to provide:

- `tickets.json`: `{ "tickets": [ { "id", "category", "ownerId", "ownerName", "status", "claimedBy", "closedBy", "updatedAt", "entries": [ { "author", "text" } ] } ] }`
- an HTTP endpoint (`GAME_TICKETS_URL`) accepting `POST { actor, action, ... }` where `action` is `create`, `reply`, `claim`, `release`, `close` or `reopen`, answering `{ ticket: { id, status, updatedAt } }` or `{ error }`
- `link.secret`: the shared key. Each request carries `X-Ticket-Time` and `X-Ticket-Signature`, an HMAC-SHA256 of `time.path.body`
- `links.properties` (`dc.<discordId>=<uuid>`, `mc.<uuid>=<discordId>`) and `players.properties` (`mc.<uuid>.name=<name>`) to match accounts

The files are read from `GAME_SERVER_DIR`, or one by one from `GAME_TICKETS_FILE`, `GAME_SECRET_FILE`, `GAME_LINKS_FILE` and `GAME_PLAYERS_FILE`.

## Development

```bash
npm run check
```

## Notes

Data is stored in JSON files under `data/`, which suits a single bot process. Keep `.env` private and handle transcripts according to your privacy rules.

## License

[MIT](LICENSE)
