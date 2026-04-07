require('dotenv').config();
// Override DNS to use Google's public resolvers — local DNS blocks MongoDB SRV lookups
const dns = require('dns');
dns.setDefaultResultOrder('ipv4first');
dns.setServers(['8.8.8.8', '8.8.4.4', '1.1.1.1']);

const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const path = require('path');

const authRoutes = require('./routes/auth');
const searchRoutes = require('./routes/search');
const drugRoutes = require('./routes/drugs');
const paymentRoutes = require('./routes/payment');
const prescriptionRoutes = require('./routes/prescription');
const adminRoutes = require('./routes/admin');
const { scheduleAggregation } = require('./jobs/aggregateDemand');

const app = express();

// ─── Middleware ────────────────────────────────────────────────────────────────
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve uploaded prescription images as static files
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// ─── Routes ───────────────────────────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/search', searchRoutes);
app.use('/api/drugs', drugRoutes);
app.use('/api/payment', paymentRoutes);
app.use('/api/prescription', prescriptionRoutes);
app.use('/api/admin', adminRoutes);

// ─── Health check ─────────────────────────────────────────────────────────────
app.get('/health', (req, res) => res.json({ status: 'ok', service: 'PharmDi API' }));

// ─── 404 handler ──────────────────────────────────────────────────────────────
app.use((req, res) => res.status(404).json({ message: 'Route not found' }));

// ─── Error handler ────────────────────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error('[Server] Unhandled error:', err);
  res.status(500).json({ message: err.message || 'Internal server error' });
});

// ─── DB + Start ───────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;

mongoose
  .connect(process.env.MONGO_URI)
  .then(() => {
    console.log('[Server] Connected to MongoDB');
    scheduleAggregation();
    app.listen(PORT, () => console.log(`[Server] PharmDi API running on port ${PORT}`));
  })
  .catch((err) => {
    console.error('[Server] MongoDB connection error:', err);
    process.exit(1);
  });
