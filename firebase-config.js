// firebase-config.js
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.9.0/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.9.0/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.9.0/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyBxWvRs99lu1rhV7YnMmQdbwvuSONwwt04",
  authDomain: "vote-online-4a64a.firebaseapp.com",
  projectId: "vote-online-4a64a",
  storageBucket: "vote-online-4a64a.firebasestorage.app",
  messagingSenderId: "1047481775291",
  appId: "1:1047481775291:web:60c698696ba95d5486a59e",
  measurementId: "G-EYTNB5X9F7"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);

// Use localhost for development, or a custom production URL if deployed
export const API_BASE_URL = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' 
    ? 'http://localhost:3000/api' 
    : 'https://your-production-backend.com/api';