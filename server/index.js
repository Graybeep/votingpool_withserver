const express = require('express');
const cors = require('cors');
const admin = require('firebase-admin');
const nodemailer = require('nodemailer');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
require('dotenv').config();

const app = express();

// Middleware
app.use(helmet());
app.use(cors());
app.use(express.json());

// Rate Limiters
const otpRequestLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 3, // limit each IP to 3 OTP requests per windowMs
    message: { error: 'Too many OTP requests from this IP, please try again after 15 minutes.' }
});

const otpVerifyLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 5, // limit each IP to 5 OTP verification attempts per windowMs
    message: { error: 'Too many verification attempts from this IP, please try again after 15 minutes.' }
});

// Initialize Firebase Admin
// WARNING: Ensure you have placed your Firebase service account JSON key in the server directory
// as 'serviceAccountKey.json'. You can generate this from Firebase Console > Project Settings > Service Accounts.
try {
    const serviceAccount = require('./serviceAccountKey.json');
    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount)
    });
} catch (error) {
    console.error("Firebase Admin Initialization Error: Please make sure serviceAccountKey.json exists in the server directory.");
}

const db = admin.firestore();

// Configure Nodemailer Transporter
// Create a real email account (like Gmail) and generate an App Password to put in the .env file.
// const transporter = nodemailer.createTransport({
//   host: "sandbox.smtp.mailtrap.io",
//   port: 2525,
//   auth: {
//     user: process.env.EMAIL_USER,
//     pass: process.env.EMAIL_PASS
//   }
// });
const transporter = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 587,
    secure: false,
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS
    }
});

// Generate Secure Password
function generatePassword() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let pass = "";
    for (let i = 0; i < 8; i++) pass += chars.charAt(Math.floor(Math.random() * chars.length));
    return pass;
}

// In-memory store for OTPs (For production, use Redis or Firestore)
const otpStore = new Map();

// Endpoint to approve a voter
app.post('/api/approve-voter', async (req, res) => {
    try {
        const { docId, name, email } = req.body;

        if (!docId || !name) {
            return res.status(400).json({ error: "Missing required fields: docId or name" });
        }

        const password = generatePassword();

        // 1. Update Firestore
        const voterRef = db.collection('voters').doc(docId);
        await voterRef.update({
            isApproved: true,
            password: password
        });

        // 2. Send Email if email is provided
        if (email) {
            const mailOptions = {
                from: `"VoteOnline Authority" <${process.env.EMAIL_USER}>`,
                to: email,
                subject: 'VoteOnline - Your Voter Registration is Approved',
                html: `
                    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 10px;">
                        <h2 style="color: #0ea5e9;">Voter Registration Approved</h2>
                        <p>Dear ${name},</p>
                        <p>Your identity has been verified and your voter registration is now active.</p>
                        <div style="background-color: #f8fafc; padding: 15px; border-radius: 8px; margin: 20px 0;">
                            <p style="margin: 0; color: #64748b;">Your Voter ID:</p>
                            <h3 style="margin: 5px 0 15px 0; color: #020617; font-size: 20px; letter-spacing: 1px;">${docId}</h3>
                            <p style="margin: 0; color: #64748b;">Your Secure Access Password:</p>
                            <h3 style="margin: 5px 0 0 0; color: #020617; font-size: 24px; letter-spacing: 2px;">${password}</h3>
                        </div>
                        <p>Please keep this password secure. You will need it along with your Voter ID to access the voting booth on election day.</p>
                        <p>Best regards,<br>VoteOnline Election Authority</p>
                    </div>
                `
            };

            await transporter.sendMail(mailOptions);
        }

        res.status(200).json({ success: true, message: "Voter approved successfully", passwordGenerated: true });

    } catch (error) {
        console.error('Error approving voter:', error);
        res.status(500).json({ error: "Failed to approve voter", details: error.message });
    }
});

// Endpoint for secure voter login
app.post('/api/voter-login', async (req, res) => {
    try {
        const { voterId, password, firebaseUID } = req.body;
        if (!voterId || !password || !firebaseUID) {
            return res.status(400).json({ error: "Missing required fields" });
        }

        const votersRef = db.collection('voters');
        const snapshot = await votersRef.where('voterId', '==', voterId).get();

        if (snapshot.empty) {
            return res.status(404).json({ error: "Voter ID not found." });
        }

        const voterDoc = snapshot.docs[0];
        const voterData = voterDoc.data();

        if (!voterData.isApproved) {
            return res.status(403).json({ error: "Your registration is still pending administrator review.", code: "PENDING" });
        }

        if (!voterData.password || voterData.password !== password) {
            return res.status(401).json({ error: "Invalid secure password." });
        }

        // Link the anonymous Firebase UID to the voter document
        await votersRef.doc(voterDoc.id).update({
            firebaseUID: firebaseUID
        });

        res.status(200).json({ success: true, voterDocId: voterDoc.id });

    } catch (error) {
        console.error('Error in voter-login:', error);
        res.status(500).json({ error: "Internal server error during authentication", details: error.message });
    }
});

// Endpoint to send OTP for Admin Login
app.post('/api/send-otp', otpRequestLimiter, async (req, res) => {
    try {
        const { email, password } = req.body;
        if (!email || !password) return res.status(400).json({ error: "Email and password are required" });

        // Securely verify password via Firebase REST API
        const FIREBASE_API_KEY = process.env.FIREBASE_API_KEY || "AIzaSyBxWvRs99lu1rhV7YnMmQdbwvuSONwwt04";
        const authResponse = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${FIREBASE_API_KEY}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password, returnSecureToken: true })
        });
        
        const authData = await authResponse.json();
        if (!authResponse.ok) {
            return res.status(401).json({ error: "Invalid email or password" });
        }
        
        const adminUid = authData.localId;
        const otp = Math.floor(100000 + Math.random() * 900000).toString();

        // Store OTP with 10 minute expiration and the verified admin UID
        otpStore.set(email, {
            code: otp,
            adminUid: adminUid,
            expires: Date.now() + 10 * 60 * 1000
        });

        const mailOptions = {
            from: `"VoteOnline Security" <${process.env.EMAIL_USER}>`,
            to: email,
            subject: 'VoteOnline - Admin Authentication OTP',
            html: `
                <div style="font-family: Arial, sans-serif; padding: 20px;">
                    <h2>Admin Login Verification</h2>
                    <p>Your one-time password (OTP) for admin login is:</p>
                    <h3 style="font-size: 24px; letter-spacing: 5px; color: #0ea5e9;">${otp}</h3>
                    <p>This code will expire in 10 minutes.</p>
                </div>
            `
        };

        await transporter.sendMail(mailOptions);
        res.status(200).json({ success: true, message: "OTP sent successfully" });

    } catch (error) {
        console.error('Error sending OTP:', error);
        res.status(500).json({ error: "Failed to send OTP", details: error.message });
    }
});

// Endpoint to verify OTP
app.post('/api/verify-otp', otpVerifyLimiter, async (req, res) => {
    try {
        const { email, otp } = req.body;
        if (!email || !otp) return res.status(400).json({ error: "Email and OTP are required" });

        const record = otpStore.get(email);
        if (!record) return res.status(400).json({ error: "No OTP found or expired" });

        if (Date.now() > record.expires) {
            otpStore.delete(email);
            return res.status(400).json({ error: "OTP has expired" });
        }

        if (record.code === otp) {
            // OTP is valid! Mint a custom token for the admin
            const customToken = await admin.auth().createCustomToken(record.adminUid);
            
            otpStore.delete(email); // OTP consumed
            res.status(200).json({ success: true, message: "OTP verified", customToken: customToken });
        } else {
            res.status(400).json({ error: "Invalid OTP" });
        }

    } catch (error) {
        res.status(500).json({ error: "Failed to verify OTP", details: error.message });
    }
});

// Middleware to verify Firebase ID Token
const verifyAdminToken = async (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Unauthorized. No token provided.' });
    }
    const idToken = authHeader.split('Bearer ')[1];
    try {
        const decodedToken = await admin.auth().verifyIdToken(idToken);
        if (decodedToken.uid !== 'nLqS17ihJXVOp3VMFrlSdRVVS7E3') {
            return res.status(403).json({ error: 'Forbidden. Admin access required.' });
        }
        req.adminUid = decodedToken.uid;
        next();
    } catch (error) {
        console.error('Error verifying auth token', error);
        return res.status(401).json({ error: 'Unauthorized. Invalid token.' });
    }
};

// Helper to batch reset voters on the backend
const resetAllVoters = async () => {
    const BATCH_LIMIT = 500;
    const votersRef = db.collection('voters');
    const snapshot = await votersRef.where('isApproved', '==', true).where('hasVoted', '==', true).get();
    
    if (snapshot.empty) return;
    
    const docs = snapshot.docs;
    for (let i = 0; i < docs.length; i += BATCH_LIMIT) {
        const chunk = docs.slice(i, i + BATCH_LIMIT);
        const batch = db.batch();
        chunk.forEach(doc => {
            batch.update(doc.ref, {
                hasVoted: false,
                votedForId: '',
                votedForName: '',
                voteTimestamp: ''
            });
        });
        await batch.commit();
    }
};

app.post('/api/reset-booth', verifyAdminToken, async (req, res) => {
    try {
        const newElectionId = 'election_' + Date.now();

        await db.collection('election_metadata').doc('current').set({
            current_election_id: newElectionId,
            created_at: new Date().toISOString()
        });

        const candidatesSnap = await db.collection('candidates').get();
        if (!candidatesSnap.empty) {
            const candidateBatch = db.batch();
            candidatesSnap.forEach(doc => {
                candidateBatch.update(doc.ref, { votes: 0 });
            });
            await candidateBatch.commit();
        }

        await resetAllVoters();

        res.status(200).json({ success: true, message: "Booth reset successfully.", newElectionId });
    } catch (error) {
        console.error("Reset booth error:", error);
        res.status(500).json({ error: "Failed to reset booth", details: error.message });
    }
});

app.post('/api/archive-election', verifyAdminToken, async (req, res) => {
    try {
        const { electionName } = req.body;
        
        const voterSnap = await db.collection('voters').where('isApproved', '==', true).get();
        const totalVoters = voterSnap.size;
        
        const candidatesSnap = await db.collection('candidates').get();
        const candidatesData = [];
        candidatesSnap.forEach(doc => {
            const c = doc.data();
            candidatesData.push({ name: c.name, party: c.party, votes: c.votes || 0 });
        });

        await db.collection('electionHistory').add({
            electionName: electionName || ('Election ' + new Date().toLocaleDateString()),
            archivedAt: new Date().toISOString(),
            totalVoters,
            candidates: candidatesData
        });

        if (!candidatesSnap.empty) {
            const deleteBatch = db.batch();
            candidatesSnap.forEach(doc => deleteBatch.delete(doc.ref));
            await deleteBatch.commit();
        }

        const newElectionId = 'election_' + Date.now();
        await db.collection('election_metadata').doc('current').set({
            current_election_id: newElectionId,
            created_at: new Date().toISOString()
        });

        await resetAllVoters();

        res.status(200).json({ success: true, message: "Election archived successfully.", newElectionId });
    } catch (error) {
        console.error("Archive election error:", error);
        res.status(500).json({ error: "Failed to archive election", details: error.message });
    }
});
// Middleware to verify Voter Token
const verifyVoterToken = async (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Unauthorized. No token provided.' });
    }
    const idToken = authHeader.split('Bearer ')[1];
    try {
        const decodedToken = await admin.auth().verifyIdToken(idToken);
        req.voterUid = decodedToken.uid;
        next();
    } catch (error) {
        console.error('Error verifying voter auth token', error);
        return res.status(401).json({ error: 'Unauthorized. Invalid token.' });
    }
};

app.post('/api/send-vote-confirmation', verifyVoterToken, async (req, res) => {
    try {
        const { voterDocId, candidateName, electionId } = req.body;
        
        if (!voterDocId || !candidateName || !electionId) {
            return res.status(400).json({ error: 'Missing required fields' });
        }

        const voterRef = db.collection('voters').doc(voterDocId);
        const voterSnap = await voterRef.get();

        if (!voterSnap.exists) {
            return res.status(404).json({ error: 'Voter not found' });
        }

        const voterData = voterSnap.data();

        if (voterData.firebaseUID !== req.voterUid) {
            return res.status(403).json({ error: 'Forbidden. UID mismatch.' });
        }

        if (!voterData.email) {
            return res.status(400).json({ error: 'Voter does not have a registered email.' });
        }

        const mailOptions = {
            from: `"VoteOnline Authority" <${process.env.EMAIL_USER}>`,
            to: voterData.email,
            subject: 'Vote Confirmation - Ballot Successfully Cast',
            html: `
                <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f8fafc; padding: 40px 20px; color: #334155;">
                    <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1); overflow: hidden;">
                        <div style="background-color: #0ea5e9; padding: 30px; text-align: center;">
                            <h1 style="color: #ffffff; margin: 0; font-size: 24px;">Ballot Successfully Cast</h1>
                        </div>
                        <div style="padding: 40px 30px;">
                            <p style="font-size: 16px; line-height: 1.6; margin-top: 0;">Dear Voter,</p>
                            <p style="font-size: 16px; line-height: 1.6;">Your vote has been securely and indelibly recorded in the election authority registry.</p>
                            
                            <div style="background-color: #f1f5f9; border-radius: 8px; padding: 20px; margin: 30px 0;">
                                <h3 style="margin-top: 0; color: #0f172a; font-size: 18px; border-bottom: 1px solid #cbd5e1; padding-bottom: 10px;">Transaction Details</h3>
                                <p style="margin: 10px 0 5px;"><strong>Voter ID:</strong> ${voterData.voterId}</p>
                                <p style="margin: 5px 0;"><strong>Election Session:</strong> ${electionId}</p>
                                <p style="margin: 5px 0;"><strong>Candidate Selected:</strong> <span style="color: #0ea5e9; font-weight: bold;">${candidateName}</span></p>
                                <p style="margin: 5px 0 0;"><strong>Timestamp:</strong> ${new Date().toLocaleString()}</p>
                            </div>

                            <p style="font-size: 16px; line-height: 1.6;">Thank you for fulfilling your civic duty and participating in this election.</p>
                            <p style="font-size: 16px; line-height: 1.6; margin-bottom: 0;">Sincerely,<br><strong>VoteOnline Authority</strong></p>
                        </div>
                        <div style="background-color: #f8fafc; padding: 20px; text-align: center; border-top: 1px solid #e2e8f0; font-size: 14px; color: #64748b;">
                            <p style="margin: 0;">This is an automated confirmation. Please do not reply to this email.</p>
                        </div>
                    </div>
                </div>
            `
        };

        transporter.sendMail(mailOptions).catch(err => console.error("Email send error:", err));

        res.status(200).json({ success: true, message: "Confirmation email queued." });
    } catch (error) {
        console.error("Confirmation email error:", error);
        res.status(500).json({ error: "Failed to send confirmation email", details: error.message });
    }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Server is running securely on port ${PORT}`);
});
