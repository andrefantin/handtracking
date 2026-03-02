# Hand Motion UI Demo

A browser-based website that connects to your webcam and lets you interact with UI elements using hand motion tracking.

## Features

- Webcam input via `getUserMedia`
- Real-time hand landmark detection using MediaPipe Tasks Vision
- Pinch gesture recognition (thumb + index)
- Gesture-based UI interactions:
  - Pinch over buttons to trigger actions
  - Pinch and drag a ball in the drag area

## Run locally

From this folder:

```bash
python3 -m http.server 5173
```

Then open:

- `http://localhost:5173`

## Usage

1. Click **Start Camera**.
2. Allow camera permissions in your browser.
3. Move your hand so your index finger hovers over a target button.
4. Pinch to click.
5. Pinch over the green ball and move your hand to drag it.

## Notes

- This needs internet access to load the MediaPipe model/CDN scripts.
- Works best with good lighting and one hand visible.

## Deploy to Vercel (Production)

This project is configured for Vercel with a production-ready `vercel.json`.

### 1) Push to GitHub

```bash
git init
git add .
git commit -m "Initial hand-tracking app"
git branch -M main
git remote add origin <your-repo-url>
git push -u origin main
```

### 2) Import in Vercel

1. Go to [Vercel](https://vercel.com/new).
2. Import your GitHub repository.
3. Framework preset: **Other** (or let Vercel auto-detect static project).
4. Build command: leave empty.
5. Output directory: leave empty.
6. Deploy.

### 3) Test after deploy

1. Open your Vercel URL with `https://`.
2. Click **Start** and allow camera permission.
3. Verify hand tracking, object drag, add (`+`) and delete (bin).

## Security/Runtime Notes

- Webcam access requires HTTPS in production (`getUserMedia`).
- CSP and camera Permissions Policy are already set in `vercel.json`.
- MediaPipe assets are loaded from:
  - `https://cdn.jsdelivr.net`
  - `https://storage.googleapis.com`
- After changing `vercel.json`, trigger a fresh deploy in Vercel so new headers are applied.
