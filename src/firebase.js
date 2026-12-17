// src/firebase.js
import { initializeApp, setLogLevel } from "firebase/app";
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";
import { connectAuthEmulator, getAuth } from "firebase/auth";
import { getDatabase } from "firebase/database";
import { getFunctions } from "firebase/functions";
import { getStorage } from "firebase/storage";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID
};

const firebaseApp = initializeApp(firebaseConfig);
setLogLevel('warning');

const firestore = getFirestore(firebaseApp);
const auth = getAuth(firebaseApp);
if (import.meta.env.DEV && firebaseConfig.projectId === 'demo-mxn-auth') {
  connectAuthEmulator(auth, 'http://127.0.0.1:19099', { disableWarnings: true });
  connectFirestoreEmulator(firestore, '127.0.0.1', 18080);
}
const realTimeDb = getDatabase(firebaseApp);
const functions = getFunctions(firebaseApp, 'australia-southeast1');
const storage = getStorage(firebaseApp);

export { firebaseApp, firestore, realTimeDb, functions, auth, storage };
