import { Router } from 'express';
import { authMiddleware, requireRole } from '../middleware/auth.js';
import { getReportSetting, updateReportSetting } from '../services/reportSetting.js';

const router = Router();

// Pengaturan Laporan Otomatis — HANYA Superadmin (pengaturan pusat/IT).
router.get('/laporan', authMiddleware, requireRole('superadmin'), (req, res) => {
  res.json({ data: getReportSetting() });
});

router.put('/laporan', authMiddleware, requireRole('superadmin'), (req, res) => {
  const { error, setting } = updateReportSetting(req.body || {});
  if (error) return res.status(400).json({ error });
  res.json({ data: setting });
});

export default router;
