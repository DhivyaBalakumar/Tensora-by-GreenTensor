import { Router } from "express";

import authRouter from "./auth.js";
import ingestionRouter from "./ingestion.js";
import onboardingRouter from "./onboarding.js";
import planRouter from "./plan.js";
import subjectsRouter from "./subjects.js";
import ragRouter from "./rag.js";
import aidsRouter from "./aids.js";
import testsRouter from "./tests.js";
import progressRouter from "./progress.js";
import sustainabilityRouter from "./sustainability.js";
import esgRouter from "./esg.js";
import editorRouter from "./editor.js";
import jamboardRouter from "./jamboard.js";
import professorRouter from "./professor.js";
import billingRouter from "./billing.js";
import notificationsRouter from "./notifications.js";

const router = Router();

// Mount versioned routes
router.use("/auth", authRouter);
router.use("/onboarding", onboardingRouter);
router.use("/ingestion", ingestionRouter);
router.use("/plan", planRouter);
router.use("/subjects", subjectsRouter);
router.use("/rag", ragRouter);
router.use("/aids", aidsRouter);
router.use("/tests", testsRouter);
router.use("/progress", progressRouter);
router.use("/sustainability", sustainabilityRouter);
router.use("/esg", esgRouter);
router.use("/editor", editorRouter);
router.use("/jamboard", jamboardRouter);
router.use("/professor", professorRouter);
router.use("/billing", billingRouter);
router.use("/notifications", notificationsRouter);

// Placeholder response for unimplemented routes
router.use((_req, res) => {
  res.status(501).json({
    error: {
      code: "NOT_IMPLEMENTED",
      message: "This endpoint is not yet implemented",
    },
  });
});

export default router;
