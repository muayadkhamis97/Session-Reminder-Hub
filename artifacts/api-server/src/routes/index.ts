import { Router, type IRouter } from "express";
import healthRouter from "./health";
import emailGroupsRouter from "./email-groups";
import sessionPortalRouter from "./session-portal";

const router: IRouter = Router();

router.use(healthRouter);
router.use(sessionPortalRouter);
router.use(emailGroupsRouter);

export default router;
