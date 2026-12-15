export { auth, createAuthRoutes, type AuthRoutesDeps } from "./routes";
export {
  authenticate,
  getRequestDb,
  isSameOrigin,
  requireActor,
  requireSession,
  WEB_CLIENT,
  type AuthEnv,
  type AuthVariables,
  type Authenticated,
} from "./middleware";
