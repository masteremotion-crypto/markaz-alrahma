import { getApp, getApps, initializeApp } from "firebase/app";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { collection, getFirestore, onSnapshot, setDoc, doc } from "firebase/firestore";

const CENTER_ID = "alrahma";
const COLLECTIONS = ["groups", "students", "attendance", "payments"];

function documentId(collectionName, record) {
  return collectionName === "attendance" ? `${record.date}_${record.studentId}` : record.id;
}

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function mergeRecords(localRecords, cloudRecords, collectionName) {
  const merged = new Map(localRecords.map((record) => [documentId(collectionName, record), record]));
  cloudRecords.forEach((record) => merged.set(documentId(collectionName, record), record));
  return [...merged.values()];
}

export function createCloudClient(config, callbacks, getLocalState) {
  const app = getApps().length ? getApp() : initializeApp(config);
  const auth = getAuth(app);
  const db = getFirestore(app);
  const remoteState = Object.fromEntries(COLLECTIONS.map((name) => [name, []]));
  const knownRecords = Object.fromEntries(COLLECTIONS.map((name) => [name, new Map()]));
  let activeUser = null;
  let isReady = false;
  let authSubscription = null;
  let collectionSubscriptions = [];
  let generation = 0;
  let currentState = null;

  function stopCollectionSubscriptions() {
    collectionSubscriptions.forEach((unsubscribe) => unsubscribe());
    collectionSubscriptions = [];
  }

  async function syncState(nextState) {
    if (!activeUser || !isReady) return;
    for (const collectionName of COLLECTIONS) {
      for (const record of nextState[collectionName]) {
        const id = documentId(collectionName, record);
        if (!id) throw new Error(`Missing document ID in ${collectionName}`);
        const data = collectionName === "attendance" ? { date: record.date, studentId: record.studentId, present: record.present } : record;
        const serialized = stableStringify(data);
        if (knownRecords[collectionName].get(id) === serialized) continue;
        await setDoc(doc(db, "centers", CENTER_ID, collectionName, id), data);
        knownRecords[collectionName].set(id, serialized);
      }
    }
  }

  function listenToCenter(user, currentGeneration) {
    const received = new Set();
    stopCollectionSubscriptions();
    COLLECTIONS.forEach((collectionName) => {
      const records = collection(db, "centers", CENTER_ID, collectionName);
      const unsubscribe = onSnapshot(records, (snapshot) => {
        if (currentGeneration !== generation) return;
        remoteState[collectionName] = snapshot.docs.map((entry) => ({ ...entry.data(), id: entry.id }));
        knownRecords[collectionName] = new Map(remoteState[collectionName].map((record) => {
          const data = collectionName === "attendance" ? { date: record.date, studentId: record.studentId, present: record.present } : record;
          return [documentId(collectionName, record), stableStringify(data)];
        }));
        received.add(collectionName);

        if (received.size !== COLLECTIONS.length) return;
        if (!isReady) {
          const localState = getLocalState();
          currentState = { ...localState };
          COLLECTIONS.forEach((name) => {
            currentState[name] = mergeRecords(localState[name] ?? [], remoteState[name], name);
          });
          isReady = true;
          callbacks.onData(currentState);
          callbacks.onUser(user);
          callbacks.onStatus("متصل — المزامنة تعمل");
          syncState(currentState).catch(callbacks.onError);
          return;
        }

        currentState = { ...currentState };
        currentState[collectionName] = mergeRecords(currentState[collectionName] ?? [], remoteState[collectionName], collectionName);
        callbacks.onData(currentState);
      }, callbacks.onError);
      collectionSubscriptions.push(unsubscribe);
    });
  }

  function start() {
    if (authSubscription) authSubscription();
    authSubscription = onAuthStateChanged(auth, (user) => {
      generation += 1;
      activeUser = user;
      isReady = false;
      currentState = null;
      stopCollectionSubscriptions();
      if (!user) {
        callbacks.onUser(null);
        callbacks.onStatus("تسجيل الدخول مطلوب");
        return;
      }
      callbacks.onStatus("جارٍ تحميل بيانات السنتر...");
      listenToCenter(user, generation);
    }, callbacks.onError);
  }

  return {
    start,
    signIn: (email, password) => signInWithEmailAndPassword(auth, email, password),
    signOut: () => signOut(auth),
    syncState: (nextState) => {
      currentState = nextState;
      return syncState(nextState);
    },
  };
}
