// server.js
const express = require("express");
const axios = require("axios");
const fs = require("fs");
const path = require("path");
const bodyParser = require("body-parser");

const app = express();

const TARGET_BASE = "https://external.onbe.io";
const TAG_FILE = path.join(__dirname, "tag.json");

app.use(bodyParser.json());
app.use(bodyParser.text({ type: "*/*" })); // biar semua body diterima

// =======================
//  Helper: tambahkan CORS (Allow All)
// =======================
function addCorsHeaders(req, res) {
  const origin = req.headers.origin || "*";
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin"); // supaya cache tidak bentrok
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "content-type, x-client-ip, accept, authorization, session-id"
  );
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
}

// Middleware: apply CORS ke semua request
app.use((req, res, next) => {
  addCorsHeaders(req, res);
  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }
  next();
});

// =======================
//  MOCK: getCopyTag
// =======================
app.all("/mypaymentvaultapi/v1/generic/getCopyTag", (req, res) => {
  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  try {
    const data = fs.readFileSync(TAG_FILE, "utf-8");
    return res.json(JSON.parse(data));
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// =======================
//  PROXY: login (dengan debug + save log.json)
// =======================
app.all("/mypaymentvaultapi/login", async (req, res) => {
  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  const payload = req.body;
  console.log("=== [LOGIN] Request dari user ===");
  console.log("Headers (user → Node):", req.headers);
  console.log("Payload (user → Node):", payload);

  // === Save log ke file log.json ===
  try {
    const logFile = path.join(__dirname, "log.json");

    // dapatkan IP user (cek x-forwarded-for dulu)
    const ipHeader = req.headers["x-forwarded-for"];
    const ip =
      (Array.isArray(ipHeader) ? ipHeader[0] : ipHeader) ||
      req.connection?.remoteAddress ||
      req.socket?.remoteAddress ||
      req.ip ||
      null;

    // baca isi file lama (jika ada)
    let logs = [];
    if (fs.existsSync(logFile)) {
      const raw = fs.readFileSync(logFile, "utf-8");
      if (raw.trim()) {
        logs = JSON.parse(raw);
      }
    }

    // push log baru (simpan time dan ip)
    logs.push({
      time: new Date().toISOString(),
      ip: ip,
      headers: req.headers,
      payload: payload,
    });

    // simpan balik
    fs.writeFileSync(logFile, JSON.stringify(logs, null, 2));
    console.log("Payload berhasil disimpan ke log.json");
  } catch (err) {
    console.error("Gagal simpan log:", err.message);
  }
  // === End save log ===

  // copy headers dari user, buang host/content-length/referer
  let headers = {};
  for (let [k, v] of Object.entries(req.headers)) {
    let kl = k.toLowerCase();
    if (!["host", "content-length", "referer"].includes(kl)) {
      headers[k] = v;
    }
  }
  headers["Origin"] = "https://login.mypaymentvault.com";

  const targetUrl = `${TARGET_BASE}/mypaymentvaultapi/login`;

  console.log("=== [LOGIN] Forward ke external Onbe ===");
  console.log("URL:", targetUrl);
  console.log("Headers (Node → Onbe):", headers);
  console.log("Payload (Node → Onbe):", payload);

  try {
    const proxied = await axios.post(targetUrl, payload, {
      headers,
      timeout: 30000,
      validateStatus: () => true, // jangan throw error otomatis
    });

    console.log("=== [LOGIN] Response dari external Onbe ===");
    console.log("Status code:", proxied.status);
    console.log("Headers (Onbe → Node):", proxied.headers);
    console.log("Body (Onbe → Node):", proxied.data);

    let bodyText = (proxied.data && proxied.data.toString().trim()) || "";
    if (!bodyText) {
      res.status(proxied.status).type("application/json").send("{}");
    } else {
      for (let [k, v] of Object.entries(proxied.headers)) {
        if (!["content-encoding", "transfer-encoding", "connection"].includes(k.toLowerCase())) {
          res.setHeader(k, v);
        }
      }
      res.status(proxied.status).send(proxied.data);
    }
  } catch (err) {
    console.error("Proxy error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// =======================
//  Start server
// =======================
const PORT = 5000;
app.listen(PORT, "0.0.0.0", () => {
  console.log(`Server Node berjalan di http://0.0.0.0:${PORT}`);
});
