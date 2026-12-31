<p align="center"><img src="docs/icon.png" width="160" alt="Orrelis icon"></p>

<h1 align="center">Orrelis</h1>

<p align="center"><b>Every Claude Code chat on your Mac, on any model, in one window.</b></p>

Orrelis is a native macOS app for running [Claude Code](https://docs.claude.com/en/docs/claude-code) with more than one model provider. It finds the chats in all your folders and lets you choose what each one runs on: your Claude plan, a ChatGPT subscription, Gemini, OpenRouter, a model on your own Mac, or anything else you have set up. You can change your mind halfway through a chat and carry on.

It runs on your Mac, reads the chat files Claude Code already keeps, and has no cloud service or account of its own.

![A chat on the Mac asking for approval, with a summary of what the command would do](docs/approval.png)

| All your chats | Graph of your folders |
| --- | --- |
| ![Recent chats from every project shown as boxes](docs/chats.png) | ![Folders drawn as a tree, with the chats of one folder stacked above it](docs/graph.png) |

![Three phone screens: recent chats, a chat, and a request with Allow and Deny](docs/phone.png)

<sub>The projects in these pictures are made up.</sub>

## Providers

A **setup** is one way of starting Claude Code. Your Claude plan is there from the start; the others come from tools you install and sign in to yourself. Each chat has a list of your setups at the top, with the model, effort and permissions beside it.

| To use | You need |
| --- | --- |
| Your Claude plan (Pro, Max, Team) | Claude Code, signed in |
| A ChatGPT subscription | [Claude Code Router](https://github.com/musistudio/claude-code-router) (CCR), which can import a Codex login, or [Free Claude Code](https://github.com/Alishahryar1/free-claude-code) (FCC) |
| Gemini | CCR or FCC, with a Gemini API key |
| OpenRouter, DeepSeek | CCR or FCC, with that provider's key |
| Kimi, Mistral, Z.AI, SiliconFlow and other compatible services | CCR |
| **Local models on your Mac** | [Ollama](https://ollama.com) or [LM Studio](https://lmstudio.ai), with a model downloaded. No account or key |
| NVIDIA NIM | FCC |
| Something else | Any one-word command that starts Claude Code and passes its options on |

- **CCR** setups for Claude Code appear in Orrelis by themselves once they are switched on in the router.
- **Ollama and LM Studio** are found by themselves: open the app, then press **Add** beside it under **Settings > Setups > Add setup**. A guide opens first, which you can save as a file. See [Local models](#local-models).
- **FCC** is offered under **Settings > Setups > Add setup** when it is installed. Its server has to be running.
- **A provider you don't have yet:** the same window can open a chat that walks you through adding one to CCR.
- **Set a usual setup** for everything, or a different one for each project.
- **Pin chats to the top of the sidebar:** a small grid above Recents on the Mac and the phone, separate from Pin chat. Settings choose how many, whether to show it, and whether the phone matches.
- **See how full a chat is:** a Context bar beside the plan limits fills up towards the point where Claude Code compacts the chat.
- **See what it costs:** plan limits for Claude, and spending and per-model prices for router setups.

### Local models

Once Ollama or LM Studio is added, its models are in the model list of every chat, beside your paid ones. You can change between them in the middle of a chat, from the Mac or from your phone.

- **Give the model at least 64K of memory** (called context length) in Ollama's or LM Studio's settings. Claude Code's own instructions are long, and [Ollama starts at 4K on many Macs](https://docs.ollama.com/context-length). The model list warns you when a loaded model has too little.
- **Pick a model that can use tools.** Claude Code needs them to read files and run commands. If a model can't, the chat says so.
- **LM Studio:** switch on its server under **Developer**.
- **While a chat is on a local model**, its helper agents and background requests use that model too. Ollama models with "cloud" in their name run on Ollama's computers, and the list says so.
- **Moving a chat to a paid model** sends that model the conversation so far, including what the local model wrote.
- Local models are usually slower and less capable than Claude, depending on the model and your Mac.

Every chat is still a Claude Code chat, whichever model answers. Orrelis does not show conversations from the ChatGPT or Gemini apps. It uses one Claude login at a time, and each provider's own terms apply.

> Orrelis is an independent community project. It is not made by, affiliated with or endorsed by Anthropic. "Claude" and "Claude Code" are trademarks of Anthropic.

## What it does

- **Finds every chat** in `~/.claude/projects`, plus chats kept separately by Claude Code Router setups, with titles, folders, models and when you last used them.
- **Approvals tab:** your 10 latest chats as large boxes, each with its title, last message and any waiting **Allow** and **Deny** buttons. Click a box to open that chat in the middle with the others around it; click any other box to go back. Filters show chats that need you, have something new, are working, open or pinned, or belong to one project.
- **Links your way:** clicking a link in a chat opens it beside the chat, or straight in your browser if you prefer. Choose which, and the browser to use, under **Settings > Appearance**. Control-click a link to pick either one just once, or to copy it.
- **More views:** a graph of your folders with chats stacked above them, and a grid desktop you arrange yourself. A keyboard-friendly tree opens from the search box.
- **Your real folders:** Control-click a folder in the graph or the grid to **add, rename, relink or delete** it. A pop-up says what will change on your Mac before you press OK. Chats follow a renamed folder and still open. Claude's own memory for the folder is copied to the new name, and the chat files are left as they are. Deleted folders go to the Bin, and the same menu undoes your last change. Orrelis leaves system folders, hidden folders and folders with something running in them alone. **Relink** is for a folder you renamed or moved yourself: point Orrelis to it and its chats open again.
- **Jump between tabs** with ⌘1 to ⌘5: Graph, Grid, Approvals, Commands, Chats.
- **Chats inside the app:** a proper chat screen with streamed replies, tool calls, file edits shown as diffs, and approval buttons. Or switch to Claude Code's own terminal screen, or open the chat in iTerm.
- **Approvals without the hunt:** anything waiting for you shows in the sidebar; press Enter to approve the request in the chat you are in. A denied request keeps "Try again" and "Run it here".
- **Commands log:** every terminal command Claude ran, searchable, with the reason it gave and the files it changed. Passwords and keys are blanked out.
- **Photos and files:** drag them into a chat or paste them. They stay where they are on your Mac and show up in the conversation. A pasted screenshot has no file of its own, so it is kept in the app's `Pasted pictures` folder. If the model you picked can't see pictures, the app says so before you send and suggests ones in the same setup that can.
- **Steps stay out of the way:** commands and file edits fold into one line, so you read what Claude says. Open the line to see them all.
- **Compacting under control:** when a long chat is shortened, you see one line, with Claude's summary folded inside. **Compact**, beside Effort, sets how big this chat gets first (100K to 1M) or compacts it now. **Settings > Chat > Model and behaviour** sets the size for each setup.
- **Fewer repeated system messages:** Claude Code reminds the model of your output style before every step, and every copy stays in the chat. Orrelis gives the reminder once per chat instead. Change that, or its wording, under **Settings > Chat > Model and behaviour**. It works for your own styles that have `keep-coding-instructions: true`; others are left to Claude Code.
- **Watch agents work:** each helper agent Claude starts gets a box above the message box. Click it to see its instructions, commands and results as they happen.
- **Replies appear as they are written**, including in a second window showing the same chat. Type, stop Claude or press Allow in either window.
- **Send now:** a message you send while Claude is working waits its turn. **Send now** stops the current work and starts on your message at once.
- **The three dots beside a chat** pin, rename or fork it, start a new chat in the same folder, or open it in Finder or iTerm. A new name is the chat's real name, in Claude Code too. A fork is a separate chat as soon as you name it: it opens at once, sits beside the original in the sidebar, and leaves the original alone.
- **Connect your phone:** scan a code in **Settings > Phone** to read, reply and approve from anywhere ([how](#your-chats-on-your-phone-over-tailscale)).
- **See what is new:** a purple dot beside a chat means Claude has written something you have not looked at. Opening the chat clears it in every window and on your phone. While Claude is still working there, a smaller white dot glows in its place. **Settings > Dots** changes the colour of every dot.
- **See who is using Chrome:** an orange dot beside a chat means it used the Claude Chrome extension in the last day, a red one the Playwright extension. Click it to jump to that tab.
- **Sign back in to Claude** from Settings, Setups, without a terminal.
- **Drafts are kept:** unsent text stays in its box when you quit, and the app reopens where you left it.
- **Several windows** (the button at the top of the sidebar, or the Dock menu), forks, side questions with `/btw` (on the phone too, where each one folds into a box you can go back to; those are kept in the app's settings folder), a websites panel and more.

## Requirements

- macOS 13 or later on Apple silicon
- [Claude Code](https://docs.claude.com/en/docs/claude-code) installed and signed in
- Xcode or its Command Line Tools (`xcode-select --install`): Orrelis reads your chats with the Python that comes with them
- Optional: Claude Code Router, Free Claude Code, iTerm2, Tailscale

## Download

1. Get the `Orrelis` zip from the [latest release](https://github.com/tylercwn/orrelis/releases/latest) and open it.
2. Drag **Orrelis** into Applications and open it.
3. macOS will stop it, because the app is not notarised by Apple. Choose **Done**, not Move to Bin.
4. Open **System Settings > Privacy & Security**, scroll down to the line about Orrelis and choose **Open Anyway**. This is needed once.

### Updates

Once a night Orrelis asks GitHub whether there is a newer version. It only accepts one that carries this project's own signature. It then restarts itself if it is night, you are away from the Mac and nothing is running; otherwise the new version starts the next time you open the app. **Settings > Updates** has a button to check now and a switch to turn this off. Version 1.0 cannot do this, so update from it by hand.

- If the Mac is asleep or Orrelis is closed at night, it checks a few minutes after the app is next running.
- The version you had is kept in `updates/previous-version` in the settings folder.
- Updating from 1.5 or older makes macOS ask once more whether Orrelis may use your folders. From 1.6 every release carries the same signature, so macOS can keep the access you gave.

If you would rather not trust a download, build it yourself:

## Build and run

```sh
git clone https://github.com/tylercwn/orrelis.git
cd orrelis
./build.sh
open dist/Orrelis.app
```

To install it, drag `dist/Orrelis.app` into Applications. An app you build yourself opens without the warning above.

## Privacy

Orrelis sends your chats nowhere of its own. Orrelis reads Claude Code's files and runs Claude Code, exactly as you would in a terminal; what you send in a chat, photos included, goes to the model you picked for it. The only thing it ever writes to a chat file is a new name, when you rename the chat. Signing in is done by Claude Code itself, in your browser. It contacts these addresses, none of which receive anything about you or your chats:

| Address | Why | How often |
| --- | --- | --- |
| `openrouter.ai/api/v1/models` | OpenRouter's public price list | once a day |
| `api.github.com` and `github.com` | whether there is a newer version, and its download | once a night, unless you switch it off |
| `captive.apple.com` | whether you are online | every 10 seconds while the window is visible |
| `speed.cloudflare.com` | the speed shown in the sidebar (up to 4 MB, less on a hotspot) | every 5 minutes while the window is visible |
| `localhost:11434` and `localhost:1234` | whether Ollama or LM Studio is running on this Mac, and its models | when you open the app, a model list or Add setup, and when you use a local chat |
| your Home Assistant | approvals sent to your phone, and your answers | only if you set it up (below) |
| `openrouter.ai/api/v1/credits` and `/key` | your OpenRouter credit and key limit, using your router's key | only if you switch it on in Settings |

Its own settings live in `~/Library/Application Support/Orrelis`.

## Grouping your projects

Folders are grouped under "Other" until you say otherwise. Edit `~/Library/Application Support/Orrelis/projects.json`, or add rules to `DEFAULT_RULES` in `backend/scan.py`:

```python
["my-website", "My website", "Client projects"],  # text in the folder path, project name, group
```

## Approvals on your phone (Home Assistant)

If you use [Home Assistant](https://www.home-assistant.io) and its iPhone or Android app, Orrelis can send each approval to your phone as a notification with **Allow** and **Deny** buttons. **Allow** needs the phone unlocked first; **Deny** works from the lock screen. Answering on the Mac clears the notification on the phone.

Create `~/Library/Application Support/Orrelis/homeassistant.json`:

```json
{"url": "http://homeassistant.local:8123", "tokenFile": "~/.config/ha_token", "notify": "mobile_app_your_phone"}
```

- `tokenFile` is a file holding a Home Assistant long-lived access token (your profile page in Home Assistant, at the bottom). The token is only sent to that Home Assistant.
- `notify` is your phone's notify service, without the `notify.` in front.
- macOS blocks plain `http://` to bare IP addresses. Use a name such as `homeassistant.local`, a Tailscale name such as `homeassistant`, or an `https://` address.
- To answer away from home, the phone's Home Assistant app needs an address it can reach from outside (for example over Tailscale).

Restart Orrelis after creating the file. Questions and plans still need the Mac; only yes-or-no requests go to the phone.

## Your chats on your phone, over Tailscale

Read your chats, reply, and press **Allow** or **Deny** from your phone. It works over [Tailscale](https://tailscale.com), a free app that links your own devices privately. The page listens **only** on the Mac's Tailscale address, and every request must carry a long random key or your password's sign-in, so nothing is reachable from the internet or from ordinary Wi-Fi.

### Set it up

Open **Settings > Phone** and follow the four steps. Each turns green when it is done.

1. **Tailscale:** install it on this Mac and on your phone, and sign in to both with the same account.
2. **Turn on** the phone page.
3. **Choose a password.** You can skip this, but then anyone holding your link or your unlocked phone can use your chats.
4. **Show code**, point your phone's camera at it and tap the link. In Safari, **Share → Add to Home Screen** keeps it as an app.

The page starts again whenever Orrelis opens. Add Orrelis to your login items (there is a button for it in the same place) and it comes back by itself after a restart.

**If the page opens blank on an iPhone:** switch on [VPN On Demand](https://tailscale.com/docs/features/client/ios-vpn-on-demand) in the Tailscale app, so it reconnects by itself.

**If your phone cannot open it:** check that Tailscale is switched on on the phone, that both devices use the same Tailscale account, and that the Mac is awake with step 2 saying **Running**.

**Lost a phone?** **Disconnect every phone** makes the old link and code useless. Remove the phone from your Tailscale account as well.

### Using it

- What the phone can do: tap the **menu button** for the sections (**Home**, **Approvals**, **New chat**, **Approval record**) and every chat, searchable, and the **Orrelis logo** to go home. **Approvals** shows the same boxes and filters as on the Mac. Read any chat, **Allow** or **Deny** waiting requests, send a message or **Stop** a reply. Above the text box are buttons for **setup**, **model**, **effort**, **permissions** and **/ commands**. A new chat, with photos and files if you like, can only start in a folder you already use.
- Orrelis must be running on the Mac. A chat that is not open there is opened when you first use it from the phone. Only choices the Mac's own pop-up offers are accepted, and switching setup waits while Claude is working.
- **Swipe right** from the left side of the screen to open the menu, and left to close it. The **three dots** beside a chat there **pin** or **fork** it. Pinned chats sit at the top, and pins are shared with the Mac.
- While Claude works, **Send** becomes **Stop**. Start typing and it is Send again; empty the box and Stop returns. A message sent meanwhile waits, with **Send now** to have Claude stop and take it at once. The reply appears as it is written.
- **Return** starts a new line; only **Send** sends. What you have typed stays with its chat when you leave it.
- **+** adds photos and files (up to 10, 50 MB each). They are moved into that chat's folder on the Mac and never replace a file: a second `notes.txt` becomes `notes 2.txt`.
- Helper agents show as small boxes above the text box. Tap one to read what it is doing, or to stop it.
- Once installed, the page updates itself when a new version of Orrelis opens.
- The phone's menu has **Recent**, **Pinned** and **All chats**, and each one folds away. Pinned chats are grouped by folder: press and hold a folder to move it up or down. The **cog** at the bottom right chooses what the menu shows, the text size, what Return does and which page opens first.
- **Pinned chats** are the same on the Mac and the phone. To keep them separate, switch that off in Settings, Pinned chats on the Mac.
- Every request starts with a **summary**: what it is for, then what to check, such as deleting files, sending data or leaving the chat's folder. It looks for known signs and can miss things, so the full request is always below it.
- What it cannot do: answer a macOS permission dialog, or work while the Mac is asleep.
- A chat that goes quiet while working is listed as **quiet on the Mac**, since it may be waiting for a permission answer at the keyboard.
- The server writes requests to no log; the token is never printed.

### The password, and a Work page inside Home Assistant

Choose or change the password in **Settings > Phone**. Once it is set the link alone opens nothing.

- The Mac checks the password and keeps only a salted scramble of it (PBKDF2, 600,000 rounds). Five wrong tries shut everyone out for 15 minutes.
- It locks after 10 minutes without a touch, when you press **Lock now**, when the password changes and when the page's server restarts.
- The same page is at `/work`, for a Home Assistant dashboard: **Settings > Dashboards > Add dashboard > Webpage**, with the address from **Copy link** in **Settings > Phone** (it ends in `/work` once a password is set). Home Assistant only shows the page; no chats, commands or passwords are stored in it.
- Only the Home Assistant address in `homeassistant.json` may show it. If you open Home Assistant by other addresses too, add them to `remote.json`: `"frames": ["http://192.168.1.10:8123"]`, then restart the page.
- A Home Assistant opened over `https://` cannot show it, because browsers block an `http://` page inside a secure one.
- You can answer everything from the phone, plans and questions included. A long request starts short: press **Show all** and **Allow** appears, so nothing is approved unread. Each answer is kept in the **Approval record** with its time and device, on the phone and under **Settings > Your data**.

## For other apps: approvals

While a chat is waiting for you, Orrelis writes `approvals.json` to its settings folder, listing each request (`tab`, `request`, `title`, `text`). Another app can answer by writing a small file to the `decisions` folder there:

```json
{"id": "any-unique-id", "tab": "…", "request": "…", "v": "allow"}
```

`v` is `allow` or `deny`. Orrelis applies it within a second and deletes the file.

## How it is built

- `Sources/`: the Mac app in Swift (window, terminals, iTerm, saved files). No dependencies.
- `web/`: the interface, plain HTML, CSS and JavaScript in a WebView that cannot reach the internet. Includes [xterm.js](https://xtermjs.org) (MIT, see `web/vendor/LICENSE-xterm.txt`).
- `backend/`: Python scripts that read chats and usage, using only the standard library.
- `tools/`: `icon.swift` draws the icon; `release.sh` builds, signs and publishes a version. `identity.sh` makes a lasting signature for the app, kept outside the repo. Without one, the app still builds, but macOS asks for access again after each build. A fork needs its own key (`swift tools/sign.swift key`) and address in `Sources/updates.swift`.

Checks: `python3 tests/test_scan.py`, `python3 tests/test_info.py`, `python3 tests/test_remote.py` and `node tests/test_explain.js`.

## Licence

MIT. See [LICENSE](LICENSE).
