// 🔐 Firebase config
const firebaseConfig = {
    apiKey: "AIzaSyC9vA-cnki4Rm-1QW8Y6GiCagw5yiu6UOs",
    authDomain: "scanpay-7a3fd.firebaseapp.com",
    projectId: "scanpay-7a3fd",
    storageBucket: "scanpay-7a3fd.firebasestorage.app",
    messagingSenderId: "979835689544",
    appId: "1:979835689544:web:d2dd608932a68a3da1167d"
};

// Initialize Firebase
if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
}
const db = firebase.firestore();

// DOM Elements
const storeInfoEl = document.getElementById("store-info");
const ordersContainer = document.getElementById("orders-container");
const qrInput = document.getElementById("qrInput");
const verificationResult = document.getElementById("verification-result");

function setVerificationMessage(html) {
    if (verificationResult) {
        verificationResult.innerHTML = html;
    }
}

async function getStoreDocWithFallback(storeId) {
    const primaryDoc = await db.collection("Stores").doc(storeId).get();
    if (primaryDoc.exists) return primaryDoc;
    return db.collection("stores").doc(storeId).get();
}

async function getOrderDocWithFallback(storeId, orderId) {
    const primaryDoc = await db.collection("Stores").doc(storeId).collection("orders").doc(orderId).get();
    if (primaryDoc.exists) return { doc: primaryDoc, base: "Stores" };

    const secondaryDoc = await db.collection("stores").doc(storeId).collection("orders").doc(orderId).get();
    return { doc: secondaryDoc, base: "stores" };
}

async function updateOrderVerification(storeId, orderId, baseCollection) {
    await db.collection(baseCollection).doc(storeId).collection("orders").doc(orderId).update({
        merchant_verified: true,
        verified_at: firebase.firestore.FieldValue.serverTimestamp()
    });
}

async function verifySession(sessionId) {
    const sessionRef = db.collection("sessions").doc(sessionId);
    const sessionDoc = await sessionRef.get();
    if (!sessionDoc.exists) {
        setVerificationMessage('<span style="color: #ff5252;">Session not found</span>');
        return;
    }

    const sessionData = sessionDoc.data();
    if (sessionData.store_id && sessionData.store_id !== STORE_ID) {
        setVerificationMessage('<span style="color: #ff5252;">Session belongs to another store</span>');
        return;
    }

    if (sessionData.status === "COMPLETED") {
        showVerificationSuccess({
            ...sessionData,
            items: sessionData.verified_items || sessionData.items || {},
            payment_mode: sessionData.payment_mode || "UPI"
        });
        return;
    }

    await sessionRef.update({
        status: "COMPLETED",
        merchant_verified: true,
        verified_at: firebase.firestore.FieldValue.serverTimestamp()
    });

    showVerificationSuccess({
        ...sessionData,
        items: sessionData.verified_items || sessionData.items || {},
        payment_mode: "UPI"
    });
}

// State
const params = new URLSearchParams(window.location.search);
let STORE_ID = params.get("store_id");

// BYPASS QR SECURITY - Set default store ID if missing
if (!STORE_ID) {
    STORE_ID = "test_store"; // Temporary test store ID
}

// 🟢 Check Store ID
// BYPASS QR SECURITY - Commented out to allow access without valid store QR
/*
if (!STORE_ID) {
    storeInfoEl.innerText = "Error: No Store ID provided";
    ordersContainer.innerHTML = "";
    throw new Error("No Store ID");
}
*/

// Always proceed (bypassed security)

// Verify payment function
function verifyPayment() {
    let qrData = qrInput?.value.trim();

    if (!qrData) {
        setVerificationMessage('<span style="color: #ff5252;">Please enter QR data</span>');
        return;
    }

    if (qrData.startsWith("upi://")) {
        try {
            const upiParams = new URLSearchParams(qrData.split("?")[1] || "");
            const tnValue = upiParams.get("tn");
            if (tnValue) {
                qrData = decodeURIComponent(tnValue);
            }
        } catch (e) {
            console.warn("Unable to parse UPI payload. Using raw scanned text.");
        }
    }

    if (/^SESS_/i.test(qrData)) {
        verifySession(qrData)
            .then(() => {
                if (qrInput) qrInput.value = "";
            })
            .catch(error => {
                console.error("Error verifying session:", error);
                setVerificationMessage('<span style="color: #ff5252;">Error verifying payment session</span>');
            });
        return;
    }

    const parts = qrData.split(':');
    if (parts.length !== 3 || parts[0] !== 'SCANPAY_ORDER') {
        setVerificationMessage('<span style="color: #ff5252;">Invalid QR format</span>');
        return;
    }

    const orderId = parts[1];
    const orderStoreId = parts[2];
    console.log("Verifying order:", orderId, "from store:", orderStoreId);

    getOrderDocWithFallback(orderStoreId, orderId)
        .then(({ doc, base }) => {
            if (!doc.exists) {
                setVerificationMessage('<span style="color: #ff5252;">Order not found</span>');
                return;
            }

            const orderData = doc.data();
            return updateOrderVerification(orderStoreId, orderId, base)
                .then(() => {
                    showVerificationSuccess(orderData);
                    if (qrInput) qrInput.value = "";
                });
        })
        .catch(error => {
            console.error("Error verifying order:", error);
            setVerificationMessage('<span style="color: #ff5252;">Error verifying payment</span>');
        });
}

// Show verification success with order details
function showVerificationSuccess(orderData) {
    const itemsHtml = Object.values(orderData.items || {}).map(item =>
        `<div>${item.name} x${item.qty} - Rs ${(item.price * item.qty).toFixed(2)}</div>`
    ).join('');

    const safeTotal = Number(orderData.total || 0);

    setVerificationMessage(`
        <div style="background: #e8f5e8; border: 1px solid #00e676; border-radius: 8px; padding: 15px; margin-top: 10px;">
            <h4 style="color: #00e676; margin: 0 0 10px 0;">Payment Verified</h4>
            <div style="font-size: 14px;">
                <strong>Order Details:</strong><br>
                ${itemsHtml}
                <hr style="border: none; border-top: 1px solid #ccc; margin: 10px 0;">
                <div style="display: flex; justify-content: space-between;">
                    <strong>Total: Rs ${safeTotal.toFixed(2)}</strong>
                    <span style="background: #333; color: white; padding: 2px 6px; border-radius: 4px; font-size: 12px;">${orderData.payment_mode || 'UPI'}</span>
                </div>
            </div>
        </div>
    `);

    setTimeout(() => {
        setVerificationMessage('');
    }, 5000);
}

// Fetch Store Meta
getStoreDocWithFallback(STORE_ID).then(doc => {
    if (doc.exists) {
        if (storeInfoEl) storeInfoEl.innerText = doc.data().store_name || "Store";
    } else {
        console.log("Store not found, using mock data for testing");
        if (storeInfoEl) storeInfoEl.innerText = "Test Store (Mock)";
    }
}).catch(() => {
    console.log("Error loading store, using mock data");
    if (storeInfoEl) storeInfoEl.innerText = "Test Store (Mock)";
});

function startOrdersListener(baseCollection) {
    return db.collection(baseCollection)
        .doc(STORE_ID)
        .collection("orders")
        .orderBy("timestamp", "desc")
        .limit(20)
        .onSnapshot((snapshot) => {
            if (!ordersContainer) return;

            ordersContainer.innerHTML = "";
            if (snapshot.empty) {
                ordersContainer.innerHTML = "<div class='empty-state'>No active orders</div>";
                return;
            }

            snapshot.forEach((doc) => {
                renderOrder(doc.id, doc.data());
            });
        }, (error) => {
            console.error(`Error getting orders from ${baseCollection}:`, error);
            if (baseCollection === "Stores") {
                startOrdersListener("stores");
                return;
            }
            if (ordersContainer) {
                ordersContainer.innerHTML = "<div class='error'>Error loading orders.</div>";
            }
        });
}

startOrdersListener("Stores");

function renderOrder(id, data) {
    // Calculate total from items if not present (fallback)
    const total = Number(data.total || 0).toFixed(2);

    // Format Items
    let itemsHtml = "";
    if (data.items) {
        for (const [key, item] of Object.entries(data.items)) {
            itemsHtml += `
                <div style="display:flex; justify-content:space-between; font-size: 0.9rem;">
                    <span>${item.name} <small>x${item.qty}</small></span>
                    <span>Rs ${(item.price * item.qty).toFixed(2)}</span>
                </div>
            `;
        }
    }

    // Format Time
    let timeString = "Just now";
    if (data.timestamp) {
        timeString = new Date(data.timestamp.toDate()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }

    // Check verification status
    let statusColor = "#ff9800"; // Orange for pending
    let statusText = "Pending Verification";

    if (data.merchant_verified) {
        statusColor = "#00e676"; // Green for verified
        statusText = "Verified ✓";
    }

    const card = document.createElement("div");
    card.className = "order-card";
    card.innerHTML = `
        <div class="order-header">
            <span>Order #${id.slice(-4).toUpperCase()}</span>
            <span style="color: ${statusColor}; font-weight: bold;">${statusText}</span>
        </div>
        <div class="order-items">
            ${itemsHtml}
        </div>
        <div class="order-total">
            Total: Rs ${total}
        </div>
    `;

    ordersContainer.appendChild(card);
}

// Add event listener for QR input
if (qrInput) {
    qrInput.addEventListener("keypress", e => {
        if (e.key === "Enter") {
            verifyPayment();
        }
    });
}

let html5QrCode;
let cameraRunning = false;

function setCameraButtonLabel(label) {
    const cameraButton = document.querySelector("button[onclick='toggleCamera()']");
    if (cameraButton) {
        cameraButton.innerHTML = label;
    }
}

function toggleCamera() {
    const readerEl = document.getElementById("reader");
    if (!readerEl) return;

    if (cameraRunning) {
        html5QrCode.stop().then(() => {
            readerEl.style.display = "none";
            cameraRunning = false;
            setCameraButtonLabel("Scan with Camera");
        }).catch(err => {
            console.log("Failed to stop camera", err);
        });
        return;
    }

    readerEl.style.display = "block";
    html5QrCode = new Html5Qrcode("reader");

    setCameraButtonLabel("Stop Camera");
    cameraRunning = true;

    const config = { fps: 10, qrbox: { width: 250, height: 250 } };

    html5QrCode.start({ facingMode: "environment" }, config, onScanSuccess, onScanFailure)
        .catch(err => {
            console.error("Error starting camera", err);
            alert("Camera error: " + err);
            readerEl.style.display = "none";
            cameraRunning = false;
            setCameraButtonLabel("Scan with Camera");
        });
}

function onScanSuccess(decodedText, decodedResult) {
    console.log(`Scan result: ${decodedText}`, decodedResult);

    if (qrInput) {
        qrInput.value = decodedText;
    }
    verifyPayment();
    toggleCamera();
}

function onScanFailure(error) {
    // console.warn(`Code scan error = ${error}`);
}



