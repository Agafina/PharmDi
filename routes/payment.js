const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const Payment = require('../models/Payment');
const verifyToken = require('../middleware/verifyToken');

// POST /api/payment/initiate
router.post('/initiate', verifyToken, async (req, res) => {
  try {
    const { searchRegion } = req.body;
    const reference = uuidv4();
    const payment = await Payment.create({
      userId: req.user.id,
      amount: 200,
      currency: 'XAF',
      searchRegion,
      status: 'pending',
      reference
    });
    res.status(201).json({ reference, amount: 200, currency: 'XAF', paymentId: payment._id });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/payment/confirm
router.post('/confirm', async (req, res) => {
  try {
    const { reference } = req.body;
    if (!reference) return res.status(400).json({ message: 'reference required' });
    const payment = await Payment.findOneAndUpdate(
      { reference },
      { status: 'confirmed' },
      { new: true }
    );
    if (!payment) return res.status(404).json({ message: 'Payment not found' });
    res.json({ confirmed: true, reference: payment.reference });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
