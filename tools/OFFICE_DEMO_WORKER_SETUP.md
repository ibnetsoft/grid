# AIR GRID 사무실 PC Demo Worker 설치 및 실행
- 현재 PC에서 Demo 종료 및 잔여 주문/포지션 확인 후 기존 Worker를 Ctrl+C로 종료합니다. 두 PC에서 동시에 실행하지 않습니다.
- 사무실 PC의 기존 코인봇 폴더와 별개로 AIR_GRID 전용 폴더를 만듭니다. Python 3 설치 여부를 확인합니다.
- AIR_GRID_START_DEMO_WORKER.ps1, AIR_GRID_OKX_DEMO_BRIDGE.py, AIR_GRID_OKX_DEMO_NATIVE.py, AIR_GRID_OKX_DEMO_WORKER.py 및 개인 로컬 설정 파일 3개(demoapi.txt, AIR_GRID_DEMO_WORKER_CLOUD.local.json, AIR_GRID_DEMO_WORKER_PAIRING.local)를 안전한 방식으로 해당 PC에 이전합니다. 비밀 파일은 GitHub/메일/공개 폴더에 업로드하지 않습니다.
- 사무실 PC의 외부 송신 IP가 OKX Demo 키에 등록한 IP와 일치하는지 직접 확인합니다. 다르면 OKX에서 실제 송신 IP만 허용하고 Read/Trade 활성, Withdraw/Transfer 비활성 상태를 유지합니다.
- PowerShell에서 AIR_GRID 전용 폴더로 이동하고 .\AIR_GRID_START_DEMO_WORKER.ps1 실행. DEMO, ENABLE DEMO, 로그인 비밀번호를 콘솔에 직접 입력합니다.
- CLOUD_AUTH_PASS 및 CLOUD_BALANCE_SYNC_PASS를 확인하고 관리자 웹을 새로고침합니다.
- Windows 재시작 또는 네트워크 중단 시 상태 확인 후 직접 다시 실행합니다. 비밀번호를 자동 저장하지 않고, RUN DEMO 로컬 승인을 유지합니다. 무인 자동 재시작 및 실거래는 지원하지 않습니다. 동일 Windows 세션의 런처 중복 실행을 차단하나 직접 Python 실행 또는 다른 PC는 차단하지 않으므로 기존 Worker를 반드시 종료합니다.
