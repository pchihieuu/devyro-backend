/**
 * Trạng thái vòng đời process, dùng chung giữa server.ts (shutdown) và
 * /health/ready: khi đang tắt, readiness trả 503 để load balancer/orchestrator
 * ngừng route request mới trước khi ta đóng kết nối.
 */
export const lifecycle = {
  shuttingDown: false,
};
