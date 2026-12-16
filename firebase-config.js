export const firebaseConfig = {
  apiKey: "AIzaSyDRYujYi108GGmN1YMUL44JkgPEBK0Xrgw",
  authDomain: "elrahma-33568.firebaseapp.com",
  projectId: "elrahma-33568",
  appId: "1:97405406827:web:22132ab4891544367e2b2e",
};

export function isFirebaseConfigured() {
  return Object.values(firebaseConfig).every((value) => value.trim().length > 0);
}
