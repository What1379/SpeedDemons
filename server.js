const express = require("express");
const http = require("http");
const path = require("path");
const { Server } = require("socket.io");
const Sim = require("./public/js/sim.js");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

app.use(express.static(path.join(__dirname, "public")));
app.get("/health", (_req, res) => res.json({ ok: true, rooms: rooms.size, players: io.engine.clientsCount, town: town.size }));

const QUICK_WAIT_MS = 12000;   // quick matches start this long after the first runner joins
const COUNTDOWN_MS = 3000;     // matches the client's "on your marks… set… go"
const TICK_MS = 50;
const MAX_SPEED = 13;          // m/s; faster than any trained athlete, used to reject impossible updates
const SKIN_IDS = ["rookie", "ocean", "forest", "sunset", "classic", "midnight"];

const rooms = new Map();       // code -> room
const roomOf = new Map();      // socket id -> room code
const town = new Map();        // socket id -> { id, name, skin, tone, x, z, h, v } for everyone walking around the world

const clampInt = (v, a, b, d) => (Number.isFinite(+v) ? Math.max(a, Math.min(b, Math.round(+v))) : d);

function cleanProfile(p) {
  p = p || {};
  const a = p.attrs || {};
  return {
    name: String(p.name || "").trim().slice(0, 16) || "Runner",
    skin: String(p.skin || "rookie").slice(0, 20),
    tone: clampInt(p.tone, 0, 4, 0),
    attrs: { accel: clampInt(a.accel, 1, 100, 1), speed: clampInt(a.speed, 1, 100, 1), stamina: clampInt(a.stamina, 1, 100, 1) },
  };
}
const levelOf = a => Math.round((a.accel + a.speed + a.stamina) / 3);

function newCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code;
  do { code = Array.from({ length: 5 }, () => chars[Math.floor(Math.random() * chars.length)]).join(""); } while (rooms.has(code));
  return code;
}

function makeRoom(distance, quick, host) {
  const room = {
    code: newCode(), distance, quick, host, status: "waiting",
    players: new Map(),      // socket id -> { id, name, skin, tone, attrs, lane, d, v, at, time }
    left: [],                // runners who quit mid-race (DNF)
    bots: [], startsAt: null, timer: null, loop: null, goAt: 0, simT: 0,
  };
  rooms.set(room.code, room);
  return room;
}

function broadcastLobby(room) {
  const players = [...room.players.values()].map(p => ({ id: p.id, name: p.name, skin: p.skin, level: levelOf(p.attrs) }));
  const base = {
    code: room.code, distance: room.distance, quick: room.quick, host: room.host, players,
    startsIn: room.startsAt ? Math.max(0, room.startsAt - Date.now()) : null,
  };
  for (const id of room.players.keys()) io.to(id).emit("lobby", { ...base, you: id });
}

function addPlayer(socket, room, profile) {
  room.players.set(socket.id, { id: socket.id, ...profile, d: 0, v: 0, at: 0, time: null });
  roomOf.set(socket.id, room.code);
  socket.join(room.code);
  if (room.players.size >= Sim.LANES) startRace(room);
  else broadcastLobby(room);
}

// ---------------------------------------------------------------- racing
function startRace(room) {
  clearTimeout(room.timer);
  room.status = "racing";
  const L = room.distance;
  const laneOrder = [3, 4, 2, 5, 1, 6];
  const humans = [...room.players.values()];
  humans.forEach((p, i) => { p.lane = laneOrder[i]; });
  const level = Math.round(humans.reduce((s, p) => s + levelOf(p.attrs), 0) / humans.length);
  const names = [...Sim.BOT_NAMES].sort(() => Math.random() - 0.5);
  room.bots = [];
  for (let i = humans.length; i < Sim.LANES; i++) {
    const skin = SKIN_IDS[Math.floor(Math.random() * SKIN_IDS.length)];
    const b = Sim.makeBot(`bot${i}`, names[i], Sim.botAttrs(level, Math.random), skin, L, Math.random);
    b.lane = laneOrder[i];
    b.tone = Math.floor(Math.random() * 5);
    room.bots.push(b);
  }
  const runners = [
    ...humans.map(p => ({ id: p.id, name: p.name, skin: p.skin, tone: p.tone, attrs: p.attrs, lane: p.lane })),
    ...room.bots.map(b => ({ id: b.id, name: b.name, skin: b.skin, tone: b.tone, attrs: b.attrs, lane: b.lane, bot: true })),
  ];
  for (const p of humans) io.to(p.id).emit("start", { distance: L, runners, you: p.id });
  room.goAt = Date.now() + COUNTDOWN_MS;
  room.simT = 0;
  room.loop = setInterval(() => tick(room), TICK_MS);
}

function tick(room) {
  const t = (Date.now() - room.goAt) / 1000;
  if (t < 0) return;
  const L = room.distance;
  while (room.simT + 1 / 60 <= t) {
    room.simT += 1 / 60;
    for (const b of room.bots) Sim.botTick(b, L, 1 / 60, room.simT, Math.random);
  }
  const list = [
    ...[...room.players.values()].map(p => [p.id, +p.d.toFixed(2), +p.v.toFixed(2), p.time || 0]),
    ...room.bots.map(b => [b.id, +b.r.d.toFixed(2), +b.r.v.toFixed(2), b.r.finished ? +b.r.time.toFixed(3) : 0]),
  ];
  io.to(room.code).emit("s", list);
  const allIn = [...room.players.values()].every(p => p.time);
  if (allIn || t > L / 2 + 180) finishRace(room);
}

function finishRace(room) {
  clearInterval(room.loop);
  room.status = "done";
  // Bots still running are fast-forwarded so everyone gets a full result.
  let t = room.simT;
  for (let i = 0; i < 60 * 600 && room.bots.some(b => !b.r.finished); i++) {
    t += 1 / 60;
    for (const b of room.bots) if (!b.r.finished) Sim.botTick(b, room.distance, 1 / 60, t, Math.random);
  }
  const list = [
    ...[...room.players.values()].map(p => ({ id: p.id, name: p.name, time: p.time })),
    ...room.left.map(p => ({ id: p.id, name: p.name, time: null })),
    ...room.bots.map(b => ({ id: b.id, name: b.name, time: b.r.time, bot: true })),
  ].sort((a, b) => (a.time ?? 1e9) - (b.time ?? 1e9));
  io.to(room.code).emit("results", { list });
  closeRoom(room);
}

function closeRoom(room) {
  clearTimeout(room.timer);
  clearInterval(room.loop);
  for (const id of room.players.keys()) {
    roomOf.delete(id);
    io.sockets.sockets.get(id)?.leave(room.code);
  }
  rooms.delete(room.code);
}

function leaveRoom(socket) {
  const room = rooms.get(roomOf.get(socket.id));
  roomOf.delete(socket.id);
  if (!room) return;
  socket.leave(room.code);
  const p = room.players.get(socket.id);
  room.players.delete(socket.id);
  if (room.players.size === 0) { closeRoom(room); return; }
  if (room.status === "waiting") {
    if (room.host === socket.id) room.host = room.players.keys().next().value;
    broadcastLobby(room);
  } else if (room.status === "racing") {
    if (p && !p.time) room.left.push(p);
    io.to(room.code).emit("left", { id: socket.id });
  }
}

// ---------------------------------------------------------------- the open world
function sendRoster() {
  io.emit("roster", [...town.values()].map(p => ({ id: p.id, name: p.name, skin: p.skin, tone: p.tone })));
}

// Positions of everyone in town who isn't in a race or lobby, 10 times a second.
setInterval(() => {
  if (!town.size) return;
  const list = [];
  for (const p of town.values()) if (!roomOf.has(p.id)) list.push([p.id, p.x, p.z, p.h, p.v]);
  io.emit("w", list);
}, 100);

// ---------------------------------------------------------------- sockets
io.on("connection", socket => {
  const err = msg => socket.emit("err", { msg });

  socket.on("quick", data => {
    const distance = +(data && data.distance);
    if (!Sim.DISTANCES.includes(distance)) return err("Unknown race distance.");
    leaveRoom(socket);
    let room = [...rooms.values()].find(r => r.quick && r.status === "waiting" && r.distance === distance && r.players.size < Sim.LANES);
    if (!room) {
      room = makeRoom(distance, true, null);
      room.startsAt = Date.now() + QUICK_WAIT_MS;
      room.timer = setTimeout(() => { if (room.status === "waiting") startRace(room); }, QUICK_WAIT_MS);
    }
    addPlayer(socket, room, cleanProfile(data.profile));
  });

  socket.on("create", data => {
    const distance = +(data && data.distance);
    if (!Sim.DISTANCES.includes(distance)) return err("Unknown race distance.");
    leaveRoom(socket);
    addPlayer(socket, makeRoom(distance, false, socket.id), cleanProfile(data.profile));
  });

  socket.on("join", data => {
    const room = rooms.get(String((data && data.code) || "").toUpperCase());
    if (!room) return err("No room with that code.");
    if (room.status !== "waiting") return err("That race has already started.");
    if (room.players.size >= Sim.LANES) return err("That room is full.");
    leaveRoom(socket);
    addPlayer(socket, room, cleanProfile(data.profile));
  });

  socket.on("startRoom", () => {
    const room = rooms.get(roomOf.get(socket.id));
    if (room && !room.quick && room.host === socket.id && room.status === "waiting") startRace(room);
  });

  // Runner position, sent ~10 times a second. Clamped so a tampered client can't teleport.
  socket.on("st", data => {
    const room = rooms.get(roomOf.get(socket.id));
    const p = room && room.players.get(socket.id);
    if (!p || room.status !== "racing" || p.time || !data) return;
    const now = Date.now();
    const since = Math.max(0, (now - Math.max(p.at || room.goAt, room.goAt)) / 1000);
    const d = +data.d, v = +data.v;
    if (!Number.isFinite(d) || !Number.isFinite(v)) return;
    p.d = Math.max(p.d, Math.min(d, p.d + since * MAX_SPEED + 0.5));
    p.v = Math.max(0, Math.min(MAX_SPEED, v));
    p.at = now;
  });

  socket.on("fin", data => {
    const room = rooms.get(roomOf.get(socket.id));
    const p = room && room.players.get(socket.id);
    if (!p || room.status !== "racing" || p.time) return;
    const elapsed = (Date.now() - room.goAt) / 1000;
    const time = +(data && data.time);
    if (!Number.isFinite(time)) return;
    // The client's own clock is used (it started at its own gun), within what the server saw.
    p.time = Math.max(room.distance / MAX_SPEED, Math.min(time, elapsed + 2));
    p.d = Math.max(p.d, room.distance);
  });

  socket.on("hello", profile => {
    const p = cleanProfile(profile), old = town.get(socket.id);
    town.set(socket.id, { id: socket.id, name: p.name, skin: p.skin, tone: p.tone, x: old ? old.x : 0, z: old ? old.z : 12, h: old ? old.h : 0, v: 0 });
    sendRoster();
  });

  socket.on("pos", data => {
    const p = town.get(socket.id);
    if (!p || !data) return;
    const x = +data.x, z = +data.z, h = +data.h, v = +data.v;
    if (![x, z, h, v].every(Number.isFinite)) return;
    p.x = Math.max(-300, Math.min(300, +x.toFixed(2)));
    p.z = Math.max(-300, Math.min(300, +z.toFixed(2)));
    p.h = +h.toFixed(2);
    p.v = Math.max(0, Math.min(MAX_SPEED, +v.toFixed(1)));
  });

  socket.on("leave", () => leaveRoom(socket));
  socket.on("disconnect", () => {
    leaveRoom(socket);
    if (town.delete(socket.id)) sendRoster();
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Speed Demons running on http://localhost:${PORT}`));
