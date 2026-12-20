/*
  Firebase 연결 설정
  - null이면 '체험 모드': 예약이 이 브라우저(localStorage)에만 저장된다.
  - Firebase 콘솔 > 프로젝트 설정 > 내 앱(웹)에서 firebaseConfig 값을 복사해 아래 null 자리에 붙여 넣는다.
    (이 값은 공개되어도 되는 식별 정보다. 실제 보호는 firestore.rules가 맡는다.)
*/
window.IR_FIREBASE_CONFIG = {
  apiKey: 'AIzaSyDsxKAmFEO_zKcK9cE9Zyq7JQGuDytU9xk',
  authDomain: 'muhan-sangsang.firebaseapp.com',
  projectId: 'muhan-sangsang',
  storageBucket: 'muhan-sangsang.firebasestorage.app',
  messagingSenderId: '359093640875',
  appId: '1:359093640875:web:c590eb37599425251e21ee'
};

/* 예시(체험 모드로 되돌리려면 위 값을 null로)
window.IR_FIREBASE_CONFIG = {
  apiKey: '...',
  authDomain: '프로젝트ID.firebaseapp.com',
  projectId: '프로젝트ID',
  storageBucket: '프로젝트ID.firebasestorage.app',
  messagingSenderId: '...',
  appId: '...'
};
*/
