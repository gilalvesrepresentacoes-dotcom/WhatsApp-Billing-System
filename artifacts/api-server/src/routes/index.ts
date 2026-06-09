import { Router, type IRouter } from "express";
import healthRouter from "./health";
import clientesRouter from "./clientes";
import faturasRouter from "./faturas";
import enviosRouter from "./envios";
import dashboardRouter from "./dashboard";
import configuracoesRouter from "./configuracoes";
import excelRouter from "./excel";
import relatoriosRouter from "./relatorios";
import backupsRouter from "./backups";
import authRouter from "./auth";
import usuariosRouter from "./usuarios";
import pixRouter from "./pix";
import coraRouter from "./cora";
import pedidookRouter from "./pedidook";
import infinitepayRouter from "./infinitepay";
import visitasRouter from "./visitas";

const router: IRouter = Router();

router.use(coraRouter);
router.use(pedidookRouter);
router.use(infinitepayRouter);
router.use(visitasRouter);
router.use(pixRouter);
router.use(authRouter);
router.use(usuariosRouter);
router.use(healthRouter);
router.use(clientesRouter);
router.use(faturasRouter);
router.use(enviosRouter);
router.use(dashboardRouter);
router.use(configuracoesRouter);
router.use(excelRouter);
router.use(relatoriosRouter);
router.use(backupsRouter);

export default router;
