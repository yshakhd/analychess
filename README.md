# Postmortem

A chess coach that works from your own Chess.com and Lichess games.

```sh
npm install      # once
npm start        # http://127.0.0.1:4180   (PORT and HOST can be set)
npm test
```

No build step. Needs Node 18 or newer. First visit asks for your usernames.

## How it coaches

1. **Reads your games.** Stockfish 19 (WebAssembly) runs in the browser, several games at once: a quick pass over every
   position, then a deeper look at each move of yours that seemed to cost something.
2. **Finds the cause.** Each move that lost 10 or more points of winning chance gets one of ten habits (`diagnose.js`):
   loose pieces, missed threats, walking into tactics, free material, own tactics, king safety, missed mates, openings,
   endgames, plans. The rules look at what the best line and the punishing reply actually win or lose.
3. **Picks one focus.** Cost per game, newer games counting more, one game's share capped at 40 points, times how
   quickly that kind of mistake can usually be fixed (`teach` in `diagnose.js`, a judgement call and easy to change).
4. **Drills it in rounds of six.** Up to two reviews that are due, three positions from your games on the focus, then
   Lichess puzzles on the same theme near your rating. Any move within 5 points of the best one is accepted.
   Wrong moves are answered on the board with the reason they fail.
5. **Brings positions back** after 3, 7, 16, 35 and 90 days when solved cleanly, the next day when not.
6. **Checks that it worked.** After 12 clean solves and 5 new games it compares the habit's cost with the starting point
   and suggests moving on if it fell by 30% or more.

## Game analysis

Every move gets a label, using three engine lines for each position (400,000 nodes, about 5 to 15 seconds a game, then stored). A computer does this ahead of time, once all games have been read; phones and tablets only label a game when it is opened, to save their battery. "Move by move"
shows the label, the evaluation before and after, the other options and how much worse each is, and what comes next.
Labels go by winning chance lost (`review.js`): under 2 points Excellent, 5 Good, 10 Inaccuracy, 20 Mistake, more a Blunder.
Great is the only good move, Brilliant a sound sacrifice, Miss an opponent's mistake left unpunished, Book a position in
Lichess's openings list. Chess.com's exact rules are not public, so some labels will differ from theirs.

## Talking to the coach

"Talk" in the menu, or "Ask the coach" in any exercise or game. The coach moves the pieces while it explains; every step
can be clicked again, and you can move pieces yourself and ask about them.

- **Claude** (`claude-opus-5-6`, or `CLAUDE_MODEL`) is used when it is available. Sign in with
  `ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart`.
  It needs API credit, and sends the position, your question, the game's moves and players' names to Anthropic.
  A declined request is retried on another Claude model automatically (`fallbacks` in `chat.mjs`).
- **Local** uses the largest Ollama model with tool support (or `LOCAL_MODEL`, `OLLAMA_URL`). Free and private, but it
  makes looser statements. The app switches to it by itself when Claude is unavailable.

**Speaking:** the microphone button beside the message box. Pausing sends the message; if you had already typed something,
the words are added to it instead. Whisper runs on this computer's processor through [Voxtype](https://voxtype.io)
(`voice.mjs`), and recordings are deleted once they are written down. It needs Voxtype and one 488 MB model, without
which the button stays hidden:

```sh
mkdir -p models && curl -L -o models/ggml-small.en.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.en.bin
```

`VOICE_MODEL` and `VOXTYPE` point to another model or program. Browsers allow the microphone only on 127.0.0.1 or https.

What keeps it honest: positions, legality and evaluations come from the app and Stockfish, not the model. Illegal moves
and slightly miscopied positions are refused, and the solution is left out of its notes while you are still solving.

## On a Raspberry Pi

`pi/deploy.sh` copies the app to `/opt/stacks/postmortem` on the Pi and runs it in a stock Node container with
`COACH=off`: no conversation, no speech, nothing to install. Tailscale serves it over https to your own devices only.
Run it again after changing the app. `PI=name` picks another machine. The analysis runs in the browser that opens the page.

**Sharing.** With `DATA_DIR` set (the Pi uses `/opt/stacks/postmortem/data`), games, analysis and progress are shared by every device.
Each browser keeps a full copy too, works without the server, and merges its changes when it is back (`merge.js`). Another copy of the app
can use the same data with `DATA_URL=https://<pi>:4180`, for example in a `.env` file. There are no accounts: whoever can open the app shares one set of data.

## Layout

| File | What it does |
|---|---|
| `server.mjs` | Serves `public/` and relays four read-only Chess.com/Lichess endpoints under a named client |
| `chat.mjs` | The coach's instructions and tools, one model turn at a time (Claude or Ollama) |
| `public/js/review.js`, `book.js` | Move labels, options and engine lines for a whole game |
| `store.mjs`, `public/js/shared.js`, `merge.js` | The shared copy on the server, keeping a browser in step with it, combining changes |
| `voice.mjs`, `public/js/voice.js` | Speech to text on this computer; recording and noticing when you stop speaking |
| `public/js/evalbar.js` | The evaluation bar beside the board, with an engine of its own |
| `public/js/talk.js` | The conversation: runs the coach's tools on the board and with Stockfish |
| `public/js/fetch-games.js` | Downloads games and puts both sites in one format |
| `public/js/analyze.js` | Engine passes, move losses, accuracy, judging moves in drills |
| `public/js/diagnose.js`, `chess-util.js` | Why a move was wrong, in words; exchange evaluation; tactic detection |
| `public/js/coach.js` | Habit report, focus, rounds, spaced repetition, opening report |
| `public/js/drill.js`, `study.js`, `river.js` | The exercises, the board, the win-chance strip |
| `public/js/store.js` | IndexedDB storage, syncing, background analysis |
| `public/js/views/` | Train, Games, Habits, Openings, Talk, Settings |

Without `DATA_DIR` or `DATA_URL`, games and progress live in the browser that opened the app. Settings has backup and restore.

## Licences

Vendored: chessground and Stockfish.js (GPL-3.0), Cburnett pieces as shipped with chessground (recoloured),
chess.js (BSD-2), Alegreya fonts (OFL). Because of the GPL parts, the app as a whole is under the GPL-3.0 (see `LICENSE`).

## On a phone

Screens with a board fit without scrolling: the board stays put, the buttons sit at the bottom, and the rest is behind tabs (`parts` in `dom.js`, and the phone section at the end of `style.css`). Anything still too long scrolls inside its own part. On its side, the board is on the left.
