// import { db } from "./config/firebase";



// async function main() {
//   const collections = await db.listCollections();

//   console.log("Firebase connected successfully.");
//   console.log("Collections:", collections.map(c => c.id));
// }

// main().catch(console.error);


import "./mqtt/client";
import "./mqtt/listener";