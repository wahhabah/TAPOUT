import { Router, type IRouter } from "express";
import healthRouter from "./health";
import catalogRouter from "./catalog";
import shoppingRouter from "./shopping";
import ordersRouter from "./orders";
import businessRouter from "./business";
import storageRouter from "./storage";
import chatbotRouter from "./chatbot";

const router: IRouter = Router();

router.use(healthRouter);
router.use(catalogRouter);
router.use(storageRouter);
router.use(chatbotRouter);
router.use(shoppingRouter);
router.use(ordersRouter);
router.use(businessRouter);

export default router;
