<p align="center"><img src="docs/icon.png" width="160" alt="Orrelis icon"></p>

<h1 align="center">Orrelis</h1>

<p align="center">Every Claude Code chat on your Mac, in one window.</p>

Orrelis is a native macOS app for people who run lots of [Claude Code](https://docs.claude.com/en/docs/claude-code) chats across lots of folders. It finds every chat you have ever had, lays them out as a map, a tree or a grid, and lets you reopen, continue and approve them without hunting through terminal windows.

It runs entirely on your Mac. It reads the chat files Claude Code already keeps and starts Claude Code for you; there is no cloud service and no account.

> Orrelis is an independent community project. It is not made by, affiliated with or endorsed by Anthropic. "Claude" and "Claude Code" are trademarks of Anthropic.

## What it does

- **Finds every chat** in `~/.claude/projects`, plus chats kept separately by Claude Code Router setups, with titles, folders, models and when you last used them.
- **Three views:** a graph of your folders with chats stacked above them, a keyboard-friendly tree, and a grid desktop you arrange yourself.
- **Chats inside the app:** a proper chat screen with streamed replies, tool calls, file edits shown as diffs, and approval buttons. Or switch to Claude Code's own terminal screen, or open the chat in iTerm.
- **Approvals without the hunt:** anything waiting for you shows in the sidebar; press Enter to approve the request in the chat you are in. A denied request keeps "Try again" and "Run it here".
- **Model setups:** use your Claude plan, or any setup from [Claude Code Router](https://github.com/musistudio/claude-code-router), with model, effort and permission mode per chat. Prices come from OpenRouter's public list.
- **Commands log:** every terminal command Claude ran, searchable, with the reason it gave and the files it changed. Passwords and keys are blanked out.
- **Photos and files:** drag them into a chat or paste them. They stay where they are on your Mac and show up in the conversation. A pasted screenshot has no file of its own, so it is kept in the app's `Pasted pictures` folder. If the model you picked can't see pictures, the app says so before you send and suggests ones in the same setup that can.
- **Watch agents work:** each helper agent Claude starts gets a box above the message box. Click it to see its instructions, commands and results as they happen.
- **Replies appear as they are written**, including in a second window showing the same chat.
- **Pin, rename and fork** from the three dots beside a chat. A new name is the chat's real name, in Claude Code too.
- **See what is new:** a purple dot beside a chat means Claude has written something you have not looked at. Opening the chat clears it in every window and on your phone. While Claude is still working there, a smaller white dot glows in its place. **Settings > Dots** changes the colour of every dot.
- **See who is using Chrome:** an orange dot beside a chat means it used the Claude Chrome extension in the last day, a red one the Playwright extension. Click it to jump to that tab.
- **Sign back in to Claude** from Settings, Setups, without a terminal.
- **Drafts are kept:** unsent text stays in its box when you quit, and the app reopens where you left it.
- **Several windows** (the button at the top of the sidebar, or the Dock menu), forks, side questions with `/btw`, a websites panel and more.

## Requirements

- macOS 13 or later on Apple silicon
- [Claude Code](https://docs.claude.com/en/docs/claude-code) installed and signed in
- Xcode or its Command Line Tools (`xcode-select --install`): Orrelis reads your chats with the Python that comes with them
- Optional: Claude Code Router, iTerm2, Tailscale

## Download

1. Get `Orrelis-1.0.zip` from the [latest release](https://github.com/tylercwn/orrelis/releases/latest) and open it.
2. Drag **Orrelis** into Applications and open it.
3. macOS will stop it, because the app is not notarised by Apple. Choose **Done**, not Move to Bin.
4. Open **System Settings > Privacy & Security**, scroll down to the line about Orrelis and choose **Open Anyway**. This is needed once.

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
| `captive.apple.com` | whether you are online | every 10 seconds while the window is visible |
| `speed.cloudflare.com` | the speed shown in the sidebar (up to 4 MB, less on a hotspot) | every 5 minutes while the window is visible |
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

`remote/` holds a small web page that shows your chats, answers approvals, and sends a message into a chat that is already open on the Mac. It listens **only** on the Mac's Tailscale address, and every request must carry a long random token or the key handed out for your Work password, so nothing is reachable from the internet or from ordinary Wi-Fi.

Open Orrelis once, then:

```sh
# copies the page into Orrelis's folder and starts it; run it again after a reboot
./remote/start.sh

# puts the full link (with the token) on the clipboard without printing it
/usr/bin/python3 "$HOME/Library/Application Support/Orrelis/remote/link.py"
```

The first run writes `remote.json` with the token, the port and the Tailscale address; only you can read it.

- Open the link once in Safari, then **Share → Add to Home Screen** for an app icon. A Shortcut with a single **Open URLs** action does the same, so the key is never typed.
- What the phone can do: tap the **menu button** for every chat, searchable, and the **Orrelis logo** to go home. Read any chat, **Allow** or **Deny** waiting requests, send a message or **Stop** a reply. Above the text box are buttons for **setup**, **model**, **effort**, **permissions** and **/ commands**. Starting a new chat is limited to folders you already use.
- Orrelis must be running on the Mac. A chat that is not open there is opened when you first use it from the phone. Only choices the Mac's own pop-up offers are accepted, and switching setup waits while Claude is working.
- While Claude works, **Send** becomes **Stop**. Start typing and it is Send again; empty the box and Stop returns. The reply appears as it is written.
- **+** adds photos and files (up to 10, 50 MB each). They are moved into that chat's folder on the Mac and never replace a file: a second `notes.txt` becomes `notes 2.txt`.
- Helper agents show as small boxes above the text box. Tap one to read what it is doing, or to stop it.
- Once installed, the page updates itself when a new version of Orrelis opens.
- What it cannot do: answer a macOS permission dialog, or work while the Mac is asleep.
- A chat that goes quiet while working is listed as **quiet on the Mac**, since it may be waiting for a permission answer at the keyboard.
- The server writes requests to no log; the token is never printed.

### A password, and a Work page inside Home Assistant

```sh
# opens a pop-up on the Mac where you choose the password; run it again to change it
/usr/bin/python3 "$HOME/Library/Application Support/Orrelis/remote/lock.py"
```

Once a password is set, the phone page asks for it too, and the link alone opens nothing.

- The Mac checks the password and keeps only a salted scramble of it (PBKDF2, 600,000 rounds). Five wrong tries shut everyone out for 15 minutes.
- It locks after 10 minutes without a touch, when you press **Lock now**, when the password changes and when the page's server restarts.
- The same page is at `/work`, for a Home Assistant dashboard: **Settings > Dashboards > Add dashboard > Webpage**, with `http://<your Mac's Tailscale address>:8765/work`. Home Assistant only shows the page; no chats, commands or passwords are stored in it.
- Only the Home Assistant address in `homeassistant.json` may show it. If you open Home Assistant by other addresses too, add them to `remote.json`: `"frames": ["http://192.168.1.10:8123"]`, then restart the page.
- A Home Assistant opened over `https://` cannot show it, because browsers block an `http://` page inside a secure one.
- Every request shows in full before **Allow**; one too long to show can only be denied there. Each answer is kept in the **Approval record** with its time and device, on the phone and under **Settings > Your data**.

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
- `tools/icon.swift`: draws the icon.

Checks: `python3 tests/test_scan.py`, `python3 tests/test_info.py` and `python3 tests/test_remote.py`.

## Licence

MIT. See [LICENSE](LICENSE).
