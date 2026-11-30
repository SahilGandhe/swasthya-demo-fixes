import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { db } from '../db.ts';
import { rateLimit } from '../middleware/auth.ts';

const router = Router();
const ContactSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(200),
  message: z.string().trim().min(5).max(3000),
});

router.post('/contact', rateLimit(5, 60_000), (req, res) => {
  const parsed = ContactSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Please enter your name, a valid email and a message.' });
  const total = (db.prepare('SELECT COUNT(*) AS c FROM contact_messages').get() as { c: number }).c;
  if (total > 5000) return res.status(503).json({ error: 'Contact form is full right now. Please try later.' });
  db.prepare('INSERT INTO contact_messages (id, name, email, message, created_at) VALUES (?,?,?,?,?)')
    .run(`msg-${crypto.randomUUID()}`, parsed.data.name, parsed.data.email, parsed.data.message, new Date().toISOString());
  res.status(201).json({ received: true });
});

export default router;
