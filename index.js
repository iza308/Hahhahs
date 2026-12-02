const express = require("express");
const multer = require("multer");
const fetch = require("node-fetch");

const app = express();
const upload = multer({ storage: multer.memoryStorage() });

app.use(express.static("public"));
app.use(express.json());

async function getCsrfToken(cookie) {
  const r = await fetch("https://auth.roblox.com/v2/logout", {
    method: "POST",
    headers: { Cookie: `.ROBLOSECURITY=${cookie}` },
  });
  const token = r.headers.get("x-csrf-token");
  if (!token) throw new Error("Khong lay duoc CSRF token, cookie co the het han.");
  return token;
}

async function uploadOne(cookie, csrfToken, buffer, name, groupId) {
  const params = new URLSearchParams({
    name: name.slice(0, 50),
    description: name.slice(0, 50),
    assetType: "Decal",
    isPublic: "True",
  });
  if (groupId) params.set("groupId", groupId);

  const url = `https://publish.roblox.com/v1/assets/upload-with-moderation?${params}`;

  let res = await fetch(url, {
    method: "POST",
    headers: { Cookie: `.ROBLOSECURITY=${cookie}`, "x-csrf-token": csrfToken, "Content-Type": "image/png" },
    body: buffer,
  });

  if (res.status === 403) {
    const newToken = res.headers.get("x-csrf-token");
    if (newToken) {
      csrfToken = newToken;
      res = await fetch(url, {
        method: "POST",
        headers: { Cookie: `.ROBLOSECURITY=${cookie}`, "x-csrf-token": csrfToken, "Content-Type": "image/png" },
        body: buffer,
      });
    }
  }

  const body = await res.text();
  return { ok: res.ok, status: res.status, body, csrfToken };
}

app.post("/api/upload", upload.array("images"), async (req, res) => {
  const { cookie, groupId } = req.body;
  const files = req.files;

  if (!cookie || !files || files.length === 0) {
    return res.status(400).json({ error: "Thieu cookie hoac anh." });
  }

  let csrfToken;
  try {
    csrfToken = await getCsrfToken(cookie);
  } catch (e) {
    return res.status(400).json({ error: String(e) });
  }

  const CONCURRENCY = 6;
  const results = new Array(files.length);
  let cursor = 0;

  async function worker() {
    while (cursor < files.length) {
      const idx = cursor++;
      const f = files[idx];
      const name = f.originalname.replace(/\.[^.]+$/, "");
      try {
        const r = await uploadOne(cookie, csrfToken, f.buffer, name, groupId);
        if (r.csrfToken) csrfToken = r.csrfToken;
        results[idx] = { name, ok: r.ok, status: r.status, body: r.body.slice(0, 200) };
      } catch (e) {
        results[idx] = { name, ok: false, error: String(e) };
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  res.json({ results });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, "0.0.0.0", () => console.log(`Running on port ${PORT}`));
