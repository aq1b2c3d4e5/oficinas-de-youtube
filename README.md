# 🎬 Oficina Virtual de YouTube

A team of AI agents in a 3D office. They turn an idea into a video, cut Shorts from it, publish to YouTube and TikTok, and reply to comments. A whiteboard shows in real time what each agent is doing.

## Start it

```powershell
npm install        # only the first time
copy .env.example .env   # then fill in your keys
npm start
```

Open **http://localhost:3000**.

Without keys it runs in **demo mode**: Claude and Higgsfield are simulated with test clips, so you can try the whole flow without spending credits.

## The team

| Agent | What it does | Uses |
|---|---|---|
| Directora | Coordinates, walks to whoever is working, and asks for your approval | — |
| Guionista | Idea → title, description, tags, scenes and 2 Shorts | Claude (`claude-opus-5-5`) |
| Productor IA | Generates each scene (5–10 s, with audio), 2 at a time | Higgsfield · Kling 3.0 Pro |
| Editor | Joins the scenes into the final video and creates the thumbnail | ffmpeg |
| Editora Shorts | Builds 9:16 verticals with a blurred background (≤ 59 s) | ffmpeg |
| Publicador YT | Uploads the video and Shorts and marks them as AI content (`containsSyntheticMedia`) | YouTube Data API |
| Publicador TikTok | Sends the Shorts to your TikTok **inbox** as drafts | TikTok Content Posting API |
| Comunidad YT | Every 15 min reads new comments, drafts a reply and publishes it once you approve | YouTube + Claude |
| Comunidad TikTok | Drafts a reply to a comment you paste | Claude |

## Nothing goes out without your OK

With `AUTO_PUBLISH=false` and `AUTO_REPLY=false`, which is the default, every upload and every reply waits in **Aprobaciones**. You can watch the video and edit each reply before approving it.

## Keys to get

1. **Anthropic**: https://console.anthropic.com → API Keys → `ANTHROPIC_API_KEY`.
2. **Higgsfield**: https://cloud.higgsfield.ai → API keys → `HF_API_KEY_ID` and `HF_API_KEY_SECRET`. It needs a balance.
3. **YouTube**: https://console.cloud.google.com
   - Create a project and enable **YouTube Data API v3**.
   - OAuth consent screen: add yourself as a test user.
   - Credentials → OAuth client of type **Aplicación web**, with redirect `http://localhost:3000/auth/youtube/callback`.
   - Copy the ID and secret into `.env`, then use "conectar" in the panel.
   - Uploads from apps Google hasn't verified stay **private** until you pass Google's audit. Change `YOUTUBE_PRIVACY` once you have it.
4. **TikTok**: https://developers.tiktok.com
   - Create an app with **Login Kit** and **Content Posting API**, scopes `user.info.basic` and `video.upload`.
   - Redirect `http://localhost:3000/auth/tiktok/callback`. TikTok may require an HTTPS URL; if so, use a tunnel like ngrok and change the redirect.

## Known limits

- **TikTok comments:** TikTok has no public API for reading or replying to comments on your videos, so that agent drafts replies for you to paste in the app.
- **Direct TikTok posting:** posting without going through the inbox requires TikTok to audit your app.
- **Visual consistency:** each scene is generated separately, so characters can change between scenes. The guionista repeats the full description in every prompt to reduce this.

## Structure

```
src/server.js        server + WebSocket + OAuth
src/office.js        shared state (agents, whiteboard, approvals)
src/pipeline.js      production flow
src/comments.js      community agents
src/services/        claude, higgsfield, ffmpeg, youtube, tiktok
public/              3D office (Three.js) and panel
media/<id>/          generated videos, Shorts, thumbnail and guion.json
.claude/skills/      19 Higgsfield skills (AKCodez) for using in Claude Code
```
