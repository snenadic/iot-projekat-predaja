const express = require('express');
const session = require("express-session");
const mongoose = require('mongoose');
const app = express();

// 1. Konekcija na bazu
mongoose.connect(process.env.MONGO_URI).then(() => console.log("DB Connected"));

// 2. Modeli
const User = mongoose.model('User', new mongoose.Schema({ username: String, password: String }));

const Device = mongoose.model('Device', new mongoose.Schema({
  device_id: { type: String, unique: true },
  owner: String,
  naziv: String,
  mesto: String,
  lat: { type: Number, default: 44.815 },
  long: { type: Number, default: 20.46 },
  status: { type: String, default: "nepoznato" },
  last_update: { type: Date, default: Date.now }
}));

const Event = mongoose.model('Event', new mongoose.Schema({
  device_id: String,
  value: String,
  timestamp: { type: Date, default: Date.now }
}), 'events');

// 3. Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(session({ secret: "iot", resave: false, saveUninitialized: false }));

app.get("/", (req, res) => {
  res.redirect("/dashboard");
});

const CSS = `
  <style>
    body { font-family: 'Segoe UI', sans-serif; margin: 0; background: #f4f7f6; color: #333; }
    .nav { background: #2c3e50; color: white; padding: 15px 20px; display: flex; justify-content: space-between; align-items: center; }
    .container { padding: 20px; max-width: 1200px; margin: auto; }
    .card { background: white; padding: 20px; border-radius: 8px; box-shadow: 0 2px 10px rgba(0,0,0,0.1); margin-bottom: 20px; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; }
    th, td { padding: 12px; text-align: left; border-bottom: 1px solid #eee; }
    th { background: #f8f9fa; }
    .status-zauzeto { color: #e74c3c; font-weight: bold; }
    .status-slobodno { color: #27ae60; font-weight: bold; }
    .btn { background: #3498db; color: white; padding: 8px 12px; text-decoration: none; border-radius: 5px; display: inline-block; border: none; cursor: pointer; font-size: 14px; }
    .btn-delete { background: #e74c3c; padding: 5px 8px; }
    #map { height: 450px; width: 100%; border-radius: 8px; z-index: 1; }
    input { padding: 8px; margin: 5px 0; width: 100%; box-sizing: border-box; border: 1px solid #ccc; border-radius: 4px; }
  </style>
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
`;

function requireAuth(req, res, next) {
  if (!req.session.user) return res.redirect("/login");
  next();
}

// 4. Rute - Auth
app.get("/login", (req, res) => res.send(CSS + `<div class="container"><div class="card"><h1>Login</h1><form method="post"><input name="username" placeholder="Korisnik"><input name="password" type="password" placeholder="Lozinka"><br><br><button class="btn">Uloguj se</button></form><br><a href="/register">Registracija</a></div></div>`));
app.post("/login", async (req, res) => {
  const user = await User.findOne({ username: req.body.username, password: req.body.password });
  if (user) { req.session.user = user; return res.redirect("/dashboard"); }
  res.send("Greška. <a href='/login'>Nazad</a>");
});
app.get("/register", (req, res) => res.send(CSS + `<div class="container"><div class="card"><h1>Registracija</h1><form method="post"><input name="username" placeholder="Korisnik"><input name="password" type="password" placeholder="Lozinka"><br><br><button class="btn">Napravi nalog</button></form></div></div>`));
app.post("/register", async (req, res) => {
  await new User({ username: req.body.username, password: req.body.password }).save();
  res.redirect("/login");
});
app.get("/logout", (req, res) => req.session.destroy(() => res.redirect("/login")));

// 5. Pico W ruta
app.post("/merenja", async (req, res) => {
  const { device_id, status } = req.body;
  await Device.findOneAndUpdate({ device_id }, { status, last_update: new Date() }, { upsert: true });
  await new Event({ device_id, value: status }).save();
  res.status(200).send("OK");
});

// 6. Dashboard
app.get("/dashboard", requireAuth, async (req, res) => {
  const devices = await Device.find({ owner: req.session.user.username });
  const rows = devices.map(d => `
    <tr>
      <td><a href="/device/${d.device_id}">${d.device_id}</a></td>
      <td>${d.naziv}</td>
      <td>${d.mesto}</td>
      <td class="status-${d.status}">${d.status.toUpperCase()}</td>
      <td>
        <a href="/delete-device/${d.device_id}" class="btn btn-delete" onclick="return confirm('Obrisati uređaj?')">🗑️</a>
      </td>
    </tr>`).join('');

  res.send(CSS + `
    <div class="nav"><span>IoT Dashboard</span><a href="/logout" style="color:white">Odjavi se (${req.session.user.username})</a></div>
    <div class="container">
      <div class="card"><div id="map"></div></div>
      <div class="card">
        <div style="display:flex; justify-content:space-between; align-items:center">
            <h2>Moji Uređaji</h2>
            <a href="/add-device" class="btn">+ Dodaj uređaj</a>
        </div>
        <table>
          <tr><th>ID</th><th>Naziv</th><th>Mesto</th><th>Status</th><th>Akcija</th></tr>
          ${rows || '<tr><td colspan="5">Nema uređaja.</td></tr>'}
        </table>
      </div>
    </div>
    <script>
      // Inicijalizacija mape
      const map = L.map('map').setView([44.815, 20.46], 12);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors'
      }).addTo(map);

      const devices = ${JSON.stringify(devices)};
      
      if (devices.length > 0) {
        const markers = [];
        devices.forEach(d => {
          if (d.lat && d.long) {
            const m = L.marker([d.lat, d.long]).addTo(map)
              .bindPopup("<b>" + d.naziv + "</b><br>Status: " + d.status.toUpperCase());
            markers.push([d.lat, d.long]);
          }
        });
        // Ako ima markera, raširi mapu da vidi sve
        if (markers.length > 0) {
           map.fitBounds(markers, {padding: [50, 50]});
        }
      }

      // Osveži samo ako nismo u sred dodavanja
      setTimeout(() => location.reload(), 15000);
    </script>
  `);
});

// 7. Dodavanje uređaja
app.get("/add-device", requireAuth, (req, res) => res.send(CSS + `
  <div class="container"><div class="card">
    <h1>Novi Uređaj</h1>
    <form method="post">
      <input name="device_id" placeholder="ID (npr. djole)" required>
      <input name="naziv" placeholder="Naziv (npr. Senzor 1)">
      <input name="mesto" placeholder="Mesto (npr. Garaža)">
      <p style="font-size:12px; color:gray">Lokacija će biti automatski preuzeta sa vašeg telefona.</p>
      <input type="hidden" name="lat" id="lat" value="44.815">
      <input type="hidden" name="long" id="long" value="20.46">
      <br><button class="btn">Sačuvaj</button> <a href="/dashboard">Nazad</a>
    </form>
    <script>
      navigator.geolocation.getCurrentPosition(p => {
        document.getElementById('lat').value = p.coords.latitude;
        document.getElementById('long').value = p.coords.longitude;
      });
    </script>
  </div></div>`));

app.post("/add-device", requireAuth, async (req, res) => {
  const { device_id, naziv, mesto, lat, long } = req.body;
  await Device.findOneAndUpdate(
    { device_id }, 
    { naziv, mesto, lat: parseFloat(lat), long: parseFloat(long), owner: req.session.user.username },
    { upsert: true }
  );
  res.redirect("/dashboard");
});

// 8. Brisanje uređaja
app.get("/delete-device/:id", requireAuth, async (req, res) => {
  await Device.deleteOne({ device_id: req.params.id, owner: req.session.user.username });
  res.redirect("/dashboard");
});

// 9. Detalji i Grafikon
app.get("/device/:id", requireAuth, async (req, res) => {
  const device = await Device.findOne({ device_id: req.params.id });
  const events = await Event.find({ device_id: req.params.id }).sort({ timestamp: -1 }).limit(20);
  const chartData = [["Vreme", "Status"], ...events.reverse().map(e => [new Date(e.timestamp).toLocaleTimeString(), e.value === 'zauzeto' ? 1 : 0])];

  res.send(CSS + `
    <div class="container">
      <div class="card">
        <h1>Uređaj: ${device.naziv}</h1>
        <p>ID: ${device.device_id} | Mesto: ${device.mesto}</p>
        <div id="chart" style="height: 350px"></div>
        <br><a href="/dashboard" class="btn">Nazad</a>
      </div>
    </div>
    <script type="text/javascript" src="https://www.gstatic.com/charts/loader.js"></script>
    <script>
      google.charts.load('current', {'packages':['corechart']});
      google.charts.setOnLoadCallback(() => {
        const data = google.visualization.arrayToDataTable(${JSON.stringify(chartData)});
        new google.visualization.LineChart(document.getElementById('chart')).draw(data, {
          title: 'Istorija zauzetosti (1=Zauzeto, 0=Slobodno)',
          legend: { position: 'bottom' },
          colors: ['#3498db'],
          curveType: 'function'
        });
      });
    </script>
  `);
});

app.listen(process.env.PORT || 10000);