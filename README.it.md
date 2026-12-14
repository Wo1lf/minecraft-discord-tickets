# Ticket Minecraft ↔ Discord

Bot Discord per i ticket, in italiano e inglese, che può riportare ogni ticket anche nel server Minecraft: giocatori e staff rispondono da entrambi i lati.

[Read in English](README.md)

## Funzioni

- Pannello pubblico: l'utente sceglie la lingua e poi la categoria in un menu privato
- Un canale privato per ticket, con ruoli staff per categoria
- Pulsanti per prendere in carico, chiudere, riaprire ed eliminare, più i comandi slash
- Trascrizioni HTML salvate in locale e inviate a un canale di log
- **Ponte col gioco** facoltativo: ticket e risposte allineati con Minecraft tramite un'API HTTP firmata

## Avvio

Servono Node.js 24.17 o successivo e un'applicazione Discord con l'intent privilegiato **Message Content**.

```bash
npm ci
cp .env.example .env   # inserisci DISCORD_TOKEN e GUILD_ID
npm start
```

Invita il bot con gli scope `bot` e `applications.commands`, poi usa `/ticket-setup` e `/ticket-panel`.

## Impostazioni

`config.json` per nome, colori, limiti e categorie; i testi sono in `locales/`. Il ponte col gioco è spento: si accende con `GAME_BRIDGE=on` ed è descritto nel [README inglese](README.md#game-bridge). Il plugin lato gioco non è incluso.

## Licenza

[MIT](LICENSE)
