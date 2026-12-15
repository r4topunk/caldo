// Vitest setup file: closes test databases so a run does not hold every PGlite instance in memory.
import { afterAll, afterEach, beforeEach } from "vitest";
import { beginTestDbScope, closeFileTestDbs, endTestDbScope } from "./testing";

beforeEach(() => beginTestDbScope());
afterEach(() => endTestDbScope());
afterAll(() => closeFileTestDbs());
