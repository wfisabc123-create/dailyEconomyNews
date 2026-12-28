# Vercel 배포 안내

이 폴더를 Vercel 프로젝트의 루트로 배포하세요. `economy-dashboard.html`과 `assets/`가 화면을 제공하고, `api/`의 서버리스 함수들이 시세·뉴스·캘린더·AI 브리핑을 제공합니다. 로컬의 `server.js`와 `start-dashboard.cmd`는 Vercel에서 사용하지 않습니다.

## GitHub 연동 배포

1. 이 폴더의 내용으로 GitHub 저장소를 만듭니다.
2. Vercel에서 **New Project**를 선택하고 해당 저장소를 Import합니다.
3. **Root Directory**를 이 폴더로 지정합니다. 저장소 루트 자체가 이 폴더라면 변경할 필요가 없습니다.
4. Framework Preset은 **Other**로 둡니다. Build Command와 Output Directory는 비워둡니다.
5. (선택) **Environment Variables**에 `GEMINI_API_KEY`를 추가하면 **Gemini AI 시황 브리핑**이 활성화됩니다. 미설정 시에도 실시간 시세·뉴스·일정 기반의 **스마트 자동 브리핑**이 기본 동작합니다.
6. Deploy를 선택합니다.

배포가 끝나면 생성된 `https://<project>.vercel.app` 주소로 어느 PC·모바일에서나 접속할 수 있으며, 모바일 브라우저에서 "홈 화면에 추가"로 앱처럼(PWA) 사용할 수 있습니다.

## 로컬 실행

```powershell
# (선택) .env.example을 .env로 복사해 GEMINI_API_KEY 입력
node server.js
```

또는 `start-dashboard.cmd`를 실행하면 `http://localhost:4177`이 자동으로 열립니다.

## CLI 배포

```powershell
npm i -g vercel
vercel --prod
```

## 유의 사항

- 외부 공개 주소이므로 API 키나 개인 정보를 코드에 직접 넣지 말고, 반드시 `.env`(로컬) 또는 Vercel 환경변수를 사용하세요.
- 현재 시세·뉴스·일정은 공개 데이터 경로를 사용하며 짧은 서버/엣지 캐시(시세 30초, 뉴스 3~5분, 일정 15~30분)를 적용해 안정성을 높였습니다.
