import "./config/firebase"; // fail fast if Firebase credentials are missing
import { startMqtt } from "./mqtt/client";

startMqtt();
