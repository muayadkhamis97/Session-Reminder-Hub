import { Router, type IRouter } from "express";
import healthRouter from "./health";
import sessionPortalRouter from "./session-portal";

const router: IRouter = Router();

router.use(healthRouter);
router.use(sessionPortalRouter);

export default router;
