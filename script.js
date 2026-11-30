const firebaseConfig = {
    apiKey: "AIzaSyA9cxdX1Fl_Xp9jY7cYTBow_85kbeQNDXc",
    authDomain: "darkroomnsi-bd41c.firebaseapp.com",
    projectId: "darkroomnsi-bd41c",
    storageBucket: "darkroomnsi-bd41c.firebasestorage.app",
    messagingSenderId: "550222388264",
    appId: "1:550222388264:web:1f618af1c51cd2d080291d",
    measurementId: "G-VWZKW4KNQ1"
};

firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();

let currentUsername = null;
let currentUserDocId = null;

// Notification Toast
function afficherNotification(message) {
    const toast = document.createElement('div');
    toast.style.position = 'fixed';
    toast.style.bottom = '20px';
    toast.style.right = '20px';
    toast.style.backgroundColor = '#78c1df';
    toast.style.color = 'black';
    toast.style.padding = '10px 20px';
    toast.style.borderRadius = '5px';
    toast.style.boxShadow = '0 2px 10px rgba(0,0,0,0.2)';
    toast.style.zIndex = '10000';
    toast.innerText = message;
    document.body.appendChild(toast);
    setTimeout(() => { toast.remove(); }, 3000);
}

// ---------- Utilitaires ----------
const LEGACY_NAMES = { Ghost: "Lorenzo", Chicky7: "Sabry", Dev: "Enzo" };
const DEFAULT_COLOR = "#3b82f6";
// Couleurs historiques des comptes créés avant l'ajout du choix de couleur
const LEGACY_COLORS = { Ghost: "#3f3f46", Chicky7: "#854d0e", Dev: "#5b21b6" };

function hslToHex(h, s, l) {
    s /= 100; l /= 100;
    const k = n => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = n => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
    return '#' + [f(0), f(8), f(4)].map(x => x.toString(16).padStart(2, '0')).join('');
}

// Couronne dorée (réservée au compte Dev)
const CROWN_SVG = `<svg class="crown" viewBox="0 0 24 16" aria-hidden="true">
    <path d="M2.5 14 L1.5 4.5 L7.5 9 L12 2 L16.5 9 L22.5 4.5 L21.5 14 Z" fill="#fbbf24" stroke="#b45309" stroke-width="1.2" stroke-linejoin="round"/>
    <rect x="2.5" y="12.2" width="19" height="2.6" rx="0.8" fill="#f59e0b" stroke="#b45309" stroke-width="1"/>
    <circle cx="1.5" cy="4.5" r="1.5" fill="#fde68a"/><circle cx="12" cy="2" r="1.6" fill="#fde68a"/><circle cx="22.5" cy="4.5" r="1.5" fill="#fde68a"/>
</svg>`;
const CROWNED_USERS = ["Dev"];

// Couleur d'un utilisateur : choisie > historique > générée à partir du pseudo
function couleurUser(pseudo) {
    const u = usersMap[pseudo];
    if (u && u.color) return u.color;
    if (LEGACY_COLORS[pseudo]) return LEGACY_COLORS[pseudo];
    let h = 0;
    for (const ch of String(pseudo)) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return hslToHex(h, 55, 40);
}

// Présence : un utilisateur est "en ligne" seulement s'il a donné signe de vie récemment
const HEARTBEAT_MS = 30000;
const ONLINE_TIMEOUT_MS = 120000;
let heartbeatTimer = null;

function estEnLigne(user) {
    if (!user.isOnline || !user.lastSeen) return false;
    const t = user.lastSeen.toDate ? user.lastSeen.toDate().getTime() : Number(user.lastSeen);
    return Date.now() - t < ONLINE_TIMEOUT_MS;
}

function demarrerHeartbeat() {
    const ping = () => db.collection("users").doc(currentUserDocId).update({
        isOnline: true,
        lastSeen: firebase.firestore.FieldValue.serverTimestamp()
    }).catch(() => {});
    ping();
    heartbeatTimer = setInterval(ping, HEARTBEAT_MS);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) ping(); });
}

function passerHorsLigne() {
    if (!currentUserDocId) return;
    clearInterval(heartbeatTimer);
    return db.collection("users").doc(currentUserDocId).update({ isOnline: false }).catch(() => {});
}
const SWATCHES = ["#3b82f6", "#10b981", "#ef4444", "#f59e0b", "#8b5cf6", "#ec4899", "#06b6d4", "#84cc16"];

let usersMap = {};        // pseudo -> données utilisateur (dont la couleur)
let cachedMessages = [];  // derniers messages reçus

function escapeHtml(str) {
    return String(str ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Texte noir ou blanc selon la luminosité de la couleur choisie (lisibilité)
function couleurTexte(hex) {
    const n = parseInt(hex.replace('#', ''), 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#111111' : '#ffffff';
}

async function hashMdp(mdp) {
    if (window.crypto && crypto.subtle) {
        const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(mdp));
        return 'sha256:' + Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
    return mdp; // contexte non sécurisé : pas de hash possible
}

// Compatible avec les anciens comptes (mot de passe en clair) et les nouveaux (hash)
async function mdpCorrect(stored, saisi) {
    if (typeof stored === 'string' && stored.startsWith('sha256:')) {
        return stored === await hashMdp(saisi);
    }
    return stored === saisi;
}

// ---------- Basculer Connexion / Inscription ----------
function afficherPanel(nom) {
    document.getElementById('loginPanel').style.display = nom === 'login' ? 'block' : 'none';
    document.getElementById('registerPanel').style.display = nom === 'register' ? 'block' : 'none';
}
document.getElementById('showRegister').addEventListener('click', (e) => { e.preventDefault(); afficherPanel('register'); });
document.getElementById('showLogin').addEventListener('click', (e) => { e.preventDefault(); afficherPanel('login'); });

// ---------- Ouverture de session ----------
async function ouvrirSession(docId, data) {
    currentUsername = data.id;
    currentUserDocId = docId;

    await db.collection("users").doc(docId).update({
        isOnline: true,
        lastSeen: firebase.firestore.FieldValue.serverTimestamp()
    });
    demarrerHeartbeat();

    document.getElementById('login-screen').style.display = 'none';
    document.getElementById('app-content').style.display = 'flex';
    document.getElementById('user-display').innerText = "Utilisateur : " + data.id;
    usersMap[data.id] = data;
    document.getElementById('colorPicker').value = couleurUser(data.id);
    if (CROWNED_USERS.includes(data.id)) {
        const wrap = document.querySelector('.color-picker-wrap');
        wrap.classList.add('crowned');
        wrap.insertAdjacentHTML('beforeend', CROWN_SVG);
    }

    initColorPicker();
    initChat();
    initCollaborativeEditor();
    initUsersPresence();
}

// ---------- Connexion ----------
async function tenterConnexion() {
    const id = document.getElementById('loginId').value.trim();
    const mdp = document.getElementById('loginPwd').value.trim();
    const errorEl = document.getElementById('loginError');
    errorEl.style.display = 'none';

    try {
        const snap = await db.collection("users").where("id", "==", id).get();
        let found = null;
        for (const d of snap.docs) {
            if (await mdpCorrect(d.data().Mdp, mdp)) { found = d; break; }
        }
        if (found) {
            await ouvrirSession(found.id, found.data());
        } else {
            errorEl.style.display = 'block';
        }
    } catch (e) {
        console.error("Erreur de connexion:", e);
    }
}

// ---------- Création de compte ----------
async function creerCompte() {
    const id = document.getElementById('regId').value.trim();
    const mdp = document.getElementById('regPwd').value.trim();
    const mdp2 = document.getElementById('regPwd2').value.trim();
    const color = document.getElementById('regColor').value;
    const errorEl = document.getElementById('registerError');
    const btn = document.getElementById('registerBtn');

    const erreur = (msg) => { errorEl.innerText = msg; errorEl.style.display = 'block'; };
    errorEl.style.display = 'none';

    if (id.length < 3 || id.length > 20) return erreur("Le pseudo doit faire entre 3 et 20 caractères.");
    if (mdp.length < 6) return erreur("Le mot de passe doit faire au moins 6 caractères.");
    if (mdp !== mdp2) return erreur("Les mots de passe ne correspondent pas.");

    btn.disabled = true;
    try {
        // Pseudo déjà pris ? (insensible à la casse)
        const all = await db.collection("users").get();
        const pris = all.docs.some(d => String(d.data().id).toLowerCase() === id.toLowerCase());
        if (pris) { btn.disabled = false; return erreur("Ce pseudo est déjà utilisé."); }

        const data = {
            id: id,
            Mdp: await hashMdp(mdp),
            color: color,
            isOnline: false,
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
        };
        const ref = await db.collection("users").add(data);
        await ouvrirSession(ref.id, data);
    } catch (e) {
        console.error("Erreur de création de compte:", e);
        erreur("Impossible de créer le compte. Réessaie plus tard.");
    }
    btn.disabled = false;
}

// ---------- Choix de couleur dans le formulaire d'inscription ----------
(function initRegisterColor() {
    const colorInput = document.getElementById('regColor');
    const swatches = document.getElementById('regSwatches');
    const preview = document.getElementById('regPreview');
    const previewName = document.getElementById('regPreviewName');
    const nameInput = document.getElementById('regId');

    function majPreview() {
        preview.style.background = colorInput.value;
        preview.style.borderColor = colorInput.value;
        preview.style.color = couleurTexte(colorInput.value);
        previewName.innerText = nameInput.value.trim() || "Pseudo";
    }

    SWATCHES.forEach(c => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'swatch';
        b.style.background = c;
        b.title = c;
        b.addEventListener('click', () => { colorInput.value = c; majPreview(); });
        swatches.appendChild(b);
    });

    colorInput.addEventListener('input', majPreview);
    nameInput.addEventListener('input', majPreview);
    majPreview();
})();

// ---------- Changement de couleur à tout moment (dans le chat) ----------
function initColorPicker() {
    const picker = document.getElementById('colorPicker');
    let timer = null;
    picker.addEventListener('input', () => {
        clearTimeout(timer);
        // petit délai pour ne pas écrire dans Firestore à chaque micro-mouvement du curseur
        timer = setTimeout(async () => {
            try {
                await db.collection("users").doc(currentUserDocId).update({ color: picker.value });
                afficherNotification("Couleur mise à jour !");
            } catch (e) {
                console.error("Erreur changement de couleur:", e);
                afficherNotification("Impossible de changer la couleur");
            }
        }, 400);
    });
}

// Écouteurs d'événements pour le Login / Inscription
document.getElementById('loginBtn').addEventListener('click', tenterConnexion);
document.getElementById('registerBtn').addEventListener('click', creerCompte);
[document.getElementById('loginId'), document.getElementById('loginPwd')].forEach(input => {
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') tenterConnexion(); });
});
['regId', 'regPwd', 'regPwd2'].forEach(id => {
    document.getElementById(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') creerCompte(); });
});

// Déconnexion volontaire (Bouton Quitter)
document.getElementById('logoutBtn').addEventListener('click', async () => {
    await passerHorsLigne();
    window.location.reload();
});

// Fermeture de l'onglet / du navigateur (le heartbeat gère les cas où ceci échoue : crash, mobile, coupure réseau)
window.addEventListener('pagehide', passerHorsLigne);
window.addEventListener('beforeunload', passerHorsLigne);

// Affichage de la liste des membres et de leur état
function initUsersPresence() {
    const usersList = document.getElementById('usersList');
    let docs = [];

    function dessinerMembres() {
        usersList.innerHTML = "";
        docs.forEach(user => {
            const div = document.createElement('div');
            div.className = 'user-item';
            div.innerHTML = `<div class="status-indicator ${estEnLigne(user) ? 'online' : 'offline'}"></div><span class="color-dot-wrap${CROWNED_USERS.includes(user.id) ? ' crowned' : ''}"><span class="color-dot" style="background:${escapeHtml(couleurUser(user.id))}"></span>${CROWNED_USERS.includes(user.id) ? CROWN_SVG : ''}</span><span>${escapeHtml(user.id)}</span>`;
            usersList.appendChild(div);
        });
    }

    db.collection("users").onSnapshot(snap => {
        usersMap = {};
        docs = snap.docs.map(d => d.data({ serverTimestamps: 'estimate' }));
        docs.forEach(u => { usersMap[u.id] = u; });
        dessinerMembres();
        renderMessages(); // une couleur a pu changer
    });

    // Rafraîchit l'état : quelqu'un qui n'envoie plus de signal passe hors ligne
    setInterval(dessinerMembres, 15000);
}

// Dessine tous les messages avec la couleur ACTUELLE de leur auteur
function renderMessages() {
    const chatBox = document.getElementById('chatBox');
    const proche = chatBox.scrollHeight - chatBox.scrollTop - chatBox.clientHeight < 60;
    chatBox.innerHTML = "";
    cachedMessages.forEach(m => {
        const div = document.createElement('div');
        const colorClass = m.sender === currentUsername ? 'sent' : 'received';
        const displayName = LEGACY_NAMES[m.sender] || m.sender;
        const userColor = couleurUser(m.sender);
        div.style.background = userColor;
        div.style.borderColor = userColor;
        div.style.color = couleurTexte(userColor);

        div.className = `message ${colorClass}`;
        const time = m.createdAt ? new Date(m.createdAt.toDate()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '...';
        div.innerHTML = `<div class="message-info"><b>${escapeHtml(displayName)}</b> <span>${time}</span></div><div class="message-text">${escapeHtml(m.text)}</div>`;
        chatBox.appendChild(div);
    });
    if (proche) chatBox.scrollTop = chatBox.scrollHeight;
}

// Initialisation de la section Chat
function initChat() {
    const chatBox = document.getElementById('chatBox');
    const chatForm = document.getElementById('chatForm');
    const userInput = document.getElementById('userInput');
    const codeRef = db.collection("workspace").doc("shared_code");

    chatForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const txt = userInput.value.trim();
        if (!txt) return;

        // Commande /clear modifiée pour tout nettoyer (Chat + Code)
        if (txt.toLowerCase() === '/clear') {
            if (confirm("Voulez-vous TOUT supprimer (Chat + Code) ?")) {
                await codeRef.set({
                    content: "",
                    lastBy: currentUsername,
                    saveName: "Nettoyage global",
                    updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                });
                const messagesSnap = await db.collection("messages").get();
                const batch = db.batch();
                messagesSnap.forEach(doc => batch.delete(doc.ref));
                await batch.commit();
                afficherNotification("Tout a été nettoyé !");
            }
            userInput.value = "";
            return;
        }

        await db.collection("messages").add({
            text: txt,
            sender: currentUsername,
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        userInput.value = "";
    });

    // Écoute en temps réel des messages
    db.collection("messages").orderBy("createdAt", "asc").onSnapshot(snap => {
        cachedMessages = snap.docs.map(d => d.data());
        renderMessages();
        const chatBox = document.getElementById('chatBox');
        chatBox.scrollTop = chatBox.scrollHeight;
    });
}

// Initialisation de l'éditeur de code collaboratif (Thonny style)
function initCollaborativeEditor() {
    const codeEditor = document.getElementById('codeEditor');
    const saveBtn = document.getElementById('saveBtn');
    const saveNameInput = document.getElementById('saveName');
    const historyBtn = document.getElementById('historyBtn');
    const historyPanel = document.getElementById('history-panel');
    const fileInput = document.getElementById('fileInput');
    const codeRef = db.collection("workspace").doc("shared_code");

    // Importation de fichier local .py
    fileInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const fileName = file.name.replace('.py', '');
        saveNameInput.value = fileName;

        const reader = new FileReader();
        reader.onload = async (ev) => { 
            const contenuImporte = ev.target.result;
            codeEditor.value = contenuImporte;
            await codeRef.set({
                content: contenuImporte,
                lastBy: currentUsername,
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            });
            afficherNotification(`Fichier "${fileName}" importé !`);
        };
        reader.readAsText(file);
    });

    // Supprimer une sauvegarde de l'historique
    async function supprimerSauvegarde(docId, itemElement) {
        await db.collection("history").doc(docId).delete();
        itemElement.remove();
        afficherNotification("Sauvegarde supprimée !");
    }

    // Génération et téléchargement du PDF
    function telechargerPDF(contenu, auteurRaw, dateLabel, nomVersion) {
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF();
        const pageWidth = doc.internal.pageSize.getWidth();
        const pageHeight = doc.internal.pageSize.getHeight();

        let auteurReel = auteurRaw;
        if (auteurRaw === "Ghost") auteurReel = "Lorenzo";
        else if (auteurRaw === "Chicky7") auteurReel = "Sabry";
        else if (auteurRaw === "Dev") auteurReel = "Enzo";

        const dessinerFooterEtResetPolice = () => {
            doc.setFont("helvetica", "bold");
            doc.setFontSize(10);
            doc.setTextColor(150);
            doc.text("Made for Cheat by Enzo.P", pageWidth / 2, pageHeight - 10, { align: "center" });
            doc.setTextColor(0);
            doc.setFont("courier", "normal");
            doc.setFontSize(10); 
        };

        doc.setFont("helvetica", "bold");
        doc.setFontSize(26);
        doc.text("Exportation Fichier Python", pageWidth / 2, 25, { align: "center" });
        
        doc.setFontSize(18);
        doc.setTextColor(59, 130, 246);
        doc.text(`Version : ${nomVersion || 'Sans nom'}`, pageWidth / 2, 35, { align: "center" });

        doc.setTextColor(0);
        doc.setFontSize(14);
        doc.text(`${dateLabel} | Par : ${auteurReel}`, pageWidth / 2, 48, { align: "center" });
        doc.setLineWidth(1);
        doc.line(20, 55, 190, 55);
        
        dessinerFooterEtResetPolice();

        const margin = 20;
        let y = 70;
        const lineHeight = 5; 
        const splitText = doc.splitTextToSize(contenu, 170);

        for (let i = 0; i < splitText.length; i++) {
            if (y > pageHeight - 25) {
                doc.addPage();
                dessinerFooterEtResetPolice();
                y = margin; 
            }
            doc.text(splitText[i], margin, y);
            y += lineHeight;
        }

        doc.save(`Save_${nomVersion || 'brute'}_${dateLabel.replace(/ /g, '_')}.pdf`);
    }

    // Charger l'historique depuis Firebase
    async function chargerHistorique() {
        historyPanel.innerHTML = "<h4>Historique des sauvegardes</h4>";
        const snap = await db.collection("history").orderBy("updatedAt", "desc").limit(10).get();
        snap.forEach(doc => {
            const data = doc.data();
            const d = data.updatedAt ? data.updatedAt.toDate() : new Date();
            const dateStr = d.toLocaleDateString('fr-FR');
            const heureStr = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
            
            let displayAuteur = data.lastBy;
            if (data.lastBy === "Ghost") displayAuteur = "Lorenzo";
            else if (data.lastBy === "Chicky7") displayAuteur = "Sabry";
            else if (data.lastBy === "Dev") displayAuteur = "Enzo";

            const item = document.createElement('div');
            item.className = "history-item";
            item.innerHTML = `
                <div style="flex:1; cursor:pointer;" class="restore">
                    <strong style="color:var(--accent-blue)">${data.saveName || 'Sans titre'}</strong><br>
                    <small>${displayAuteur} - ${dateStr} à ${heureStr}</small>
                </div>
                <div class="history-actions">
                    <button class="btn-pdf" title="PDF">📄</button>
                    <button class="btn-delete" title="Supprimer">🗑️</button>
                </div>
            `;
            
            // Restaurer le code au clic sur l'élément
            item.querySelector('.restore').onclick = () => { 
                if(confirm("Restaurer ce code ?")) {
                    codeEditor.value = data.content;
                    codeRef.set({
                        content: data.content,
                        lastBy: currentUsername,
                        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                    });
                }
            };
            
            // Bouton PDF
            item.querySelector('.btn-pdf').onclick = (e) => {
                e.stopPropagation();
                telechargerPDF(data.content, data.lastBy, `${dateStr} à ${heureStr}`, data.saveName);
            };
            
            // Bouton Supprimer
            item.querySelector('.btn-delete').onclick = (e) => {
                e.stopPropagation();
                supprimerSauvegarde(doc.id, item);
            };
            
            historyPanel.appendChild(item);
        });
    }

    // Synchronisation de la saisie utilisateur
    codeEditor.addEventListener('input', () => {
        codeRef.set({
            content: codeEditor.value,
            lastBy: currentUsername,
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });
    });

    // Écoute en temps réel des changements sur le code partagé
    codeRef.onSnapshot(doc => {
        if (doc.exists && document.activeElement !== codeEditor) {
            codeEditor.value = doc.data().content;
            let lastAuteur = doc.data().lastBy;
            if (lastAuteur === "Ghost") lastAuteur = "Lorenzo";
            else if (lastAuteur === "Chicky7") lastAuteur = "Sabry";
            else if (lastAuteur === "Dev") lastAuteur = "Enzo";
            document.getElementById('last-editor').innerText = "Modifié par : " + lastAuteur;
        }
    });

    // Bouton de confirmation de sauvegarde de version
    saveBtn.addEventListener('click', async () => {
        const customName = saveNameInput.value.trim() || "Sans Titre";
        const payload = { 
            content: codeEditor.value, 
            lastBy: currentUsername, 
            saveName: customName,
            updatedAt: firebase.firestore.FieldValue.serverTimestamp() 
        };
        await db.collection("history").add(payload);
        saveNameInput.value = "";
        saveBtn.innerText = "✅";
        afficherNotification("Sauvegarde : " + customName);
        setTimeout(() => saveBtn.innerText = "Confirmer", 2000);
    });

    // Affichage / Masquage du panneau d'historique
    historyBtn.addEventListener('click', () => {
        const isVisible = historyPanel.style.display === 'block';
        historyPanel.style.display = isVisible ? 'none' : 'block';
        if (!isVisible) chargerHistorique();
    });
}
