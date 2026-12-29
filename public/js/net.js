// Connection to the multiplayer server (Socket.IO). Works from the hosted page or, when the game is
// opened from a file, from the server address typed on the race screen.
const Net = {
  sock: null,
  url: null,

  serverURL() {
    if (/^https?:$/.test(location.protocol)) return location.origin;
    let v = document.getElementById('serverInput').value.trim().replace(/\/+$/, '');
    if (v && !/^https?:\/\//i.test(v)) v = 'https://' + v;
    return v;
  },

  loadIO(url) {
    return new Promise((res, rej) => {
      if (window.io) return res();
      const s = document.createElement('script');
      s.src = url + '/socket.io/socket.io.js';
      s.onload = () => res();
      s.onerror = () => { s.remove(); rej(new Error("Couldn't reach the game server. Check the address and your internet.")); };
      document.head.appendChild(s);
    });
  },

  async connect() {
    const url = this.serverURL();
    if (!url) throw new Error('Enter the game server address first.');
    if (this.sock && this.url === url && this.sock.connected) return this.sock;
    if (this.sock) { this.sock.disconnect(); this.sock = null; }
    await this.loadIO(url);
    try { localStorage.setItem('sd_server', url); } catch (e) { /* not saved */ }
    const s = io(url, { transports: ['websocket', 'polling'], timeout: 8000 });
    this.sock = s; this.url = url;
    s.on('connect', () => App.sayHello());
    s.on('roster', list => App.onRoster(list));
    s.on('w', list => World.onWorldStates(list));
    s.on('lobby', d => App.onLobby(d));
    s.on('start', d => App.onOnlineStart(d));
    s.on('s', list => Race.onStates(list));
    s.on('results', d => Race.onResults(d.list));
    s.on('left', d => Race.playerLeft(d.id));
    s.on('err', d => App.toast(d.msg, true));
    s.on('disconnect', () => App.onDisconnect());
    await new Promise((res, rej) => {
      if (s.connected) return res();
      s.once('connect', res);
      s.once('connect_error', () => rej(new Error("Couldn't connect to the game server.")));
    });
    return s;
  },

  send(ev, data) { if (this.sock && this.sock.connected) this.sock.emit(ev, data); },
};
