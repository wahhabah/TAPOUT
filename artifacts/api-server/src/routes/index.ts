import { Router, type IRouter } from "express";
import healthRouter from "./health";
import catalogRouter from "./catalog";
import shoppingRouter from "./shopping";
import ordersRouter from "./orders";
import businessRouter from "./business";
import storageRouter from "./storage";

const router: IRouter = Router();

router.use(healthRouter);
router.use(catalogRouter);
router.use(shoppingRouter);
router.use(ordersRouter);
router.use(businessRouter);
router.use(storageRouter);

export default router;
