import { Router } from 'express';
import auth from './auth.js';
import menu from './menu.js';
import orders from './orders.js';
import printing from './printing.js';
import purchases from './purchases.js';
import reports from './reports.js';
import shifts from './shifts.js';
import settings from './settings.js';
import users from './users.js';
import admin from './admin.js';
import customers from './customers.js';

const router = Router();
router.use(auth);
router.use(menu);
router.use(orders);
router.use(printing);
router.use(purchases);
router.use(reports);
router.use(shifts);
router.use(settings);
router.use(users);
router.use(admin);
router.use(customers);

export default router;
