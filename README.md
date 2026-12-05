<a id="top"></a>

# 브리핑 머신 (Briefing Machine)

> 텔레그램으로 공지문, 포스터 사진, 짧은 메모를 보내면 Gemini가 구글 캘린더 일정과 Google Tasks 할 일로 분리해 등록하고, 정해진 시각에 브리핑을 보내주는 GAS 기반 봇과 미니 웹앱입니다.

공지문이나 회의 메모를 받을 때마다 캘린더 앱과 할 일 앱을 번갈아 열며 날짜와 기한을 옮겨 적는 과정을 줄이기 위해 만들었습니다. 별도 서버 없이 GAS와 Gemini API 무료 등급으로 동작합니다.

* 소스 코드: [code.js](code.js) (GAS 백엔드), [briefing_ui.html](briefing_ui.html) (미니 웹앱 UI)

### 바로가기
<p>
  <a href="#features"><img src="https://img.shields.io/badge/%EC%8B%A4%EC%A0%9C%20%EB%8F%99%EC%9E%91%20%EC%86%8C%EA%B0%9C-2563EB?style=for-the-badge" alt="실제 동작 소개"></a>
  <a href="#commands"><img src="https://img.shields.io/badge/%EB%AA%85%EB%A0%B9%EC%96%B4%20%EC%B9%98%ED%8A%B8%EC%8B%9C%ED%8A%B8-0EA5E9?style=for-the-badge" alt="명령어 치트시트"></a>
  <a href="#setup"><img src="https://img.shields.io/badge/%EC%A7%81%EC%A0%91%20%EB%A7%8C%EB%93%A4%EC%96%B4%20%EB%B3%B4%EA%B8%B0-10B981?style=for-the-badge" alt="직접 만들어 보기"></a>
  <a href="#architecture"><img src="https://img.shields.io/badge/%EC%95%84%ED%82%A4%ED%85%8D%EC%B2%98-6366F1?style=for-the-badge" alt="아키텍처"></a>
  <a href="#properties"><img src="https://img.shields.io/badge/%ED%99%98%EA%B2%BD%20%EB%B3%80%EC%88%98%20%EA%B7%9C%EA%B2%A9-8B5CF6?style=for-the-badge" alt="환경 변수 규격"></a>
  <a href="#faq"><img src="https://img.shields.io/badge/%EC%A3%BC%EC%9D%98%EC%82%AC%ED%95%AD%20%EB%B0%8F%20FAQ-F59E0B?style=for-the-badge" alt="주의사항 및 FAQ"></a>
  <a href="CHANGELOG.md"><img src="https://img.shields.io/badge/%EB%B3%80%EA%B2%BD%20%EC%9D%B4%EB%A0%A5-475569?style=for-the-badge" alt="변경 이력"></a>
</p>

---

### 모바일 실제 구동 미리보기

#### 1) 오늘, 내일, 주간 브리핑 3종 수신
예약한 시각마다 자동으로 발송되며, 채팅창에서 `/브리핑`, `/내일브리핑`, `/주간브리핑`을 입력해 즉시 받아볼 수 있습니다.

<p align="center">
  <img src="assets/demo_briefings.gif" alt="오늘·내일·주간 브리핑 3종 실구동 데모" width="280">
</p>

#### 2) 자연어 줄글 입력과 대화형 수정 후 일정 및 할 일 등록
채팅을 입력하면 Gemini가 일정과 할 일로 나누어 미리보기를 띄우고, 수정 요청을 보낸 뒤 `[확인]`을 누르면 구글 캘린더와 Google Tasks에 등록합니다.

<p align="center">
  <img src="assets/demo_register.gif" alt="자연어 일정·할 일 등록 및 대화형 수정 데모" width="280">
</p>

#### 3) 채팅창에서 할 일 관리 
채팅방에서 `/할일`과 `/완료`로 할 일 확인 및 완료 처리합니다.

<p align="center">
  <img src="assets/demo_tasks.gif" alt="채팅창 할 일 확인 및 완료 데모" width="280">
</p>

#### 4) 웹앱 대시보드
웹앱을 열어 브리핑 스케줄과 할 일 체크박스를 터치로 관리할 수 있습니다.

<p align="center">
  <img src="assets/demo_webapp.gif" alt="텔레그램 미니 웹앱 터치 실구동 데모" width="280">
</p>

---

<a id="features"></a>

## 1. 실제로 이렇게 동작합니다

### 1.1 줄글, 공지문, 사진을 보내면 일정과 할 일을 분리
별도 명령어나 양식 없이 텔레그램 채팅방에 문장을 입력하거나 공문서, 포스터, 시간표 사진을 전송하면 Gemini가 일정과 할 일을 구분합니다.

* **일정과 할 일 분류.** 시각이나 기간이 정해진 약속, 회의, 행사는 구글 캘린더(개인 `primary` 또는 업무 서브 캘린더, 다일 종일 일정 지원)에 넣고, 특정 기한까지 처리해야 하는 업무는 Google Tasks 할 일(마감일, `[HH:mm까지]` 마감 시각 말머리, 관련 URL과 메모 포함)로 나눕니다.
* **등록 전 확인 절차.**
  1. **시간 중복 검사.** 등록 전에 기존 구글 캘린더를 조회해 겹치는 일정이 있으면 경고를 띄웁니다.
  2. **미리보기와 대화형 수정.** 바로 저장하지 않고 `[확인]`과 `[취소]` 버튼이 달린 미리보기를 30분간 유지합니다. 대기 중에 "회의 시간 3시로 변경해줘"라고 보내면 내용을 고쳐 다시 보여줍니다.
  3. **5분 되돌리기.** 등록 완료 메시지 아래에 `[되돌리기]` 버튼이 5분간 유지되며, 누르면 해당 건의 일정과 할 일만 삭제합니다.

| 1) 자연어 입력과 사전 확인 미리보기 | 2) 대화형 수정과 등록 완료 |
| :---: | :---: |
| <img src="assets/feature_register_preview.png" alt="자연어 일정 및 할 일 등록 미리보기" width="320"> | <img src="assets/feature_modify_confirm.png" alt="대화형 수정 후 등록 완료 및 되돌리기" width="320"> |

### 1.2 정한 요일과 시각에 도착하는 브리핑
시각과 요일(`매일`, `평일`, `주말`, `월,수,금` 등)을 지정해 두면 한국 시간(KST) 정각에 텔레그램으로 브리핑이 도착합니다. 명령어로 즉시 조회할 수도 있습니다.

* **오늘 브리핑 (`/브리핑`).** 오늘의 일정, 오늘 마감과 기한 지난 할 일, 향후 7일 할 일을 요약합니다.
* **내일 브리핑 (`/내일브리핑`).** 내일의 일정과 마감 할 일을 미리 보여줍니다.
* **주간 브리핑 (`/주간브리핑`).** 향후 7일간 일정이나 할 일이 있는 날짜만 골라 일자별로 묶어 보여줍니다.

![오늘·내일·주간 브리핑 3종 한눈에 비교](assets/briefing_3types.png)

* **채팅과 웹앱 브리핑 설정.** 채팅방에서 `/브리핑추가 08:30 평일`, `/브리핑목록`, `/브리핑삭제 08:30`으로 예약을 관리할 수 있습니다. 하단 메뉴 버튼이나 `/설정`으로 미니 웹앱을 열면 스위치(ON/OFF)와 휠 타임피커로 시각과 요일을 설정할 수 있습니다.

| 채팅으로 브리핑 설정 및 조회 | 미니 웹앱에서 브리핑 자동 발송 및 시각 설정 |
| :---: | :---: |
| <img src="assets/feature_briefing_config_and_run.png" alt="채팅 브리핑 설정 및 조회" width="360"> | <img src="assets/webapp_briefing_detail.png" alt="미니 웹앱 브리핑 설정 화면" width="260"> |

### 1.3 채팅창과 미니 웹앱에서 할 일 관리
할 일 조회와 완료 처리는 채팅 명령어와 미니 웹앱 두 가지 방식을 모두 지원합니다.

* **채팅방에서 조회와 완료.** `/할일`을 입력하면 마감일순(기한 지남, 오늘, 미래 순)으로 번호가 붙은 미완료 목록을 출력합니다. `/완료 2`나 `/완료 보고서`처럼 번호 또는 키워드를 입력하면 해당 항목을 완료 처리합니다.
* **미니 웹앱 대시보드.** 채팅창 좌측 하단 메뉴 버튼이나 `/설정`의 `[브리핑 설정 열기]`를 누르면 미니 웹앱이 열립니다. 3종 브리핑 설정(ON/OFF, 시각, 요일), 할 일 필터(전체, 오늘, 기한 지남, 기한 없음), 상세 내용 수정, 체크박스 터치 완료 처리를 한 화면에서 실행합니다.

| 채팅 `/할일` 확인 및 `/완료` 처리 | `/설정` 미니 웹앱 실행 버튼 |
| :---: | :---: |
| <img src="assets/feature_tasks_complete.png" alt="채팅 할 일 조회 및 완료 처리" width="300"> | <img src="assets/feature_webapp_launcher.png" alt="설정 명령어 미니 웹앱 실행" width="360"> |

| 미니 웹앱 홈 대시보드 | 미니 웹앱 할 일 확인 및 완료 처리 |
| :---: | :---: |
| <img src="assets/webapp_home.png" alt="미니 웹앱 홈 대시보드" width="260"> | <img src="assets/webapp_tasks.png" alt="미니 웹앱 할 일 관리 화면" width="260"> |

### 1.4 봇 프로필 사진을 미니 웹앱 아바타로 동기화
`@BotFather`에서 봇의 프로필 사진(`/setuserpic`)을 등록하면, 미니 웹앱 상단의 기본 시계 아이콘(`⏰`) 자리에 84px 원형 아바타가 표시됩니다. 프로필 사진이 없거나 삭제되면 기본 시계 아이콘으로 돌아갑니다.

* **동기화 방법.**
  1. 미니 웹앱 홈 상단의 아바타(또는 `⏰` 아이콘)를 터치한 뒤 팝업에서 `[지금 동기화]` 버튼을 누르면 새로고침 없이 최신 사진이 반영됩니다.
  2. 텔레그램 봇 채팅방에서 `/스케줄봇프로필` (또는 `/bot_profile`)을 입력해 동기화할 수도 있습니다.
* **캐싱과 보안.** GAS가 텔레그램 서버에서 이미지를 내려받아 `ScriptProperties`에 저장하므로 봇 토큰이 브라우저에 노출되지 않습니다. 클라이언트는 `localStorage`에 이미지를 캐싱해 다음 실행 시 즉시 표시합니다.

| 1) 상단 아바타(`⏰`) 터치 | 2) 동기화 확인 모달 | 3) 봇 프로필 사진 적용 완료 |
| :---: | :---: | :---: |
| <img src="assets/webapp_avatar_tap.png" alt="웹앱 상단 아바타 터치" width="240"> | <img src="assets/webapp_avatar_sync.png" alt="웹앱 봇 프로필 사진 동기화 모달" width="240"> | <img src="assets/webapp_avatar_applied.png" alt="봇 프로필 사진이 적용된 미니 웹앱" width="240"> |

<p align="right"><a href="#top">맨 위로 이동</a></p>

---

<a id="commands"></a>

## 2. 자주 쓰는 명령어 치트시트

#### 즉시 조회 및 할 일 관리
| 명령어 (영문 별칭) | 설명 및 사용 예시 |
| :--- | :--- |
| `/브리핑` (`/briefing`) | 오늘의 일정 및 일간·주간 할 일 즉시 브리핑 |
| `/내일브리핑` (`/tbriefing`) | 내일의 일정 및 마감 할 일 사전 브리핑 |
| `/주간브리핑` (`/wbriefing`) | 향후 7일간의 일정·할 일 주간 종합 브리핑 (빈 날짜 생략) |
| `/할일` (`/tasks`, `/todo`) | 미완료 할 일 목록을 마감일순 번호와 함께 조회 |
| `/완료 [번호/제목]` | 해당 번호 또는 제목의 할 일을 즉시 완료 처리 (예: `/완료 1`, `/완료 보고서`) |

#### 자동 브리핑 스케줄 제어 (오늘 / 내일 / 주간)
| 구분 | 켜기 / 끄기 / 목록 | 시각 추가 / 삭제 예시 |
| :--- | :--- | :--- |
| **오늘 브리핑** | `/브리핑시작` · `/브리핑중지` · `/브리핑목록` | `/브리핑추가 07:30` (매일)<br>`/브리핑추가 07:30 월,수,금`<br>`/브리핑삭제 07:30 목` (목요일만 부분 삭제) |
| **내일 브리핑** | `/내일브리핑시작` · `/내일브리핑중지` · `/내일브리핑목록` | `/내일브리핑추가 20:00 평일`<br>`/내일브리핑삭제 20:00` |
| **주간 브리핑** | `/주간브리핑시작` · `/주간브리핑중지` · `/주간브리핑목록` | `/주간브리핑추가 08:00 월`<br>`/주간브리핑삭제 08:00` |

> 요일을 생략하거나 `매일`을 입력하면 월요일부터 일요일까지 전체가 등록됩니다. `평일`(월~금), `주말`(토,일), `월화`, `월,수,금` 형식을 지원하며, 이미 있는 시각에 새 요일을 추가하면 기존 요일과 합쳐집니다.

#### 시스템 및 웹앱 설정
| 명령어 (영문 별칭) | 설명 |
| :--- | :--- |
| `/설정` (`/브리핑설정`, `/settings`) | 미니 웹앱 브리핑·할 일 컨트롤 센터 열기 버튼 호출 |
| `/스케줄봇프로필` (`/bot_profile`) | 텔레그램 봇 프로필 사진을 웹앱 원형 아바타로 수동 동기화 |
| `/트리거확인` (`/trigger`) | 구글 서버의 3종 자동 브리핑 타이머 작동 상태 점검 |
| `/명령어` (`/help`, `/menu`) | 전체 명령어 및 사용법 안내 메시지 출력 |
| `/start` (`/id`) | 봇 작동 확인 및 내 텔레그램 `Chat ID` 조회 |

<p align="right"><a href="#top">맨 위로 이동</a></p>

---

<a id="setup"></a>

## 3. 내 계정에 직접 띄워보기 (초기 구축 가이드)

개인 서버나 도메인 없이 구글 계정과 텔레그램 계정만으로 구축할 수 있습니다. 아래 6단계를 순서대로 진행하세요.

> 가이드와 스크린샷의 봇 이름(`나만의 브리핑 비서 (예시)`), 봇 유저네임(`sample_briefing_2026_bot`), 캘린더 이름(`업무 일정 (예시)`), GAS 프로젝트 이름(`나만의 브리핑 머신 (예시)`)은 예시입니다. 실제 구축 시 원하는 이름으로 바꾸어 사용해도 됩니다.

```text
[1단계] 텔레그램 봇 생성 (@BotFather /newbot, 프로필 사진 /setuserpic)
   │
[2단계] 본인 Chat ID 확인 (@userinfobot 또는 getUpdates API)
   │
[3단계] Gemini API 키 발급 (https://aistudio.google.com/)
   │
[4단계] 구글 캘린더 ID 확인 (primary 및 선택적 서브 캘린더)
   │
[5단계] GAS 프로젝트 생성, 코드 등록, Google Tasks API 고급 서비스 추가, 스크립트 속성 입력
   │
[6단계] 웹 앱 배포(액세스 권한: 모든 사용자) 및 텔레그램 웹훅과 메뉴 버튼 연동
```

### 1단계. 텔레그램 봇 생성 및 토큰 발급
1. 텔레그램 검색창에서 `@BotFather`(파란색 공식 인증 배지 확인)를 찾아 `/start`로 대화를 시작합니다.
2. `/newbot`을 입력한 뒤 순서대로 응답합니다.
   * **봇 이름(Name).** 채팅 목록에 표시될 이름을 원하는 대로 입력합니다 (예: `나만의 브리핑 비서 (예시)`).
   * **봇 유저네임(Username).** 영문자로 시작하고 반드시 `bot` 또는 `_bot`으로 끝나며 중복되지 않는 아이디를 입력합니다 (예: `sample_briefing_2026_bot`).
3. 생성이 끝나면 아래와 같은 HTTP API 토큰이 출력됩니다. 이 값이 `TELEGRAM_BOT_TOKEN`이며, 외부에 노출되지 않게 보관하세요.
   ```text
   Use this token to access the HTTP API:
   7123456789:AAFlx...
   ```
4. **(선택) 프로필 사진 등록.** `@BotFather`에 `/setuserpic`을 입력하고 생성한 봇을 선택한 뒤, 원하는 이미지를 사진 형식(압축 전송)으로 보냅니다. 등록 후 `/스케줄봇프로필` 명령이나 미니 웹앱 상단 아바타 터치(`지금 동기화`)를 실행하면 미니 웹앱 헤더에 원형 아바타로 적용됩니다.

<img src="assets/step1_botfather_newbot.png" alt="1단계: @BotFather 새 봇 생성 화면" width="680">

### 2단계. 내 텔레그램 Chat ID 확인
허가된 본인만 캘린더와 할 일을 조작할 수 있도록 1인 보안 인증(`MY_CHAT_ID`)에 사용합니다.
* **방법 1 (`@userinfobot` 이용).**
  1. 텔레그램에서 `@userinfobot`을 검색해 `/start`를 전송합니다.
  2. 회신 메시지의 `Id:` 뒤에 표시된 숫자(예: `123456789`)를 복사합니다.

  <img src="assets/step2_chat_id.png" alt="2단계: @userinfobot Chat ID 확인 화면" width="680">

* **방법 2 (공식 API로 직접 확인).**
  1. 1단계에서 만든 본인 봇 채팅방에 아무 메시지(예: `안녕`)를 보냅니다.
  2. 브라우저 주소창에 아래 URL(`<봇토큰>` 자리에 1단계 토큰 대입)을 입력해 접속합니다.
     ```text
     https://api.telegram.org/bot<봇토큰>/getUpdates
     ```
  3. 응답 JSON의 `"from":{"id": 123456789, ...}` 항목에서 숫자 ID를 확인합니다.

### 3단계. Gemini API 키 발급
1. [Google AI Studio](https://aistudio.google.com/)에 접속해 구글 계정으로 로그인합니다.
2. 좌측 또는 상단의 `[Get API key]`를 누른 뒤 `[API 키 만들기]`를 클릭하고 프로젝트를 선택하거나 새로 만들어 키를 생성합니다.
3. 생성된 `AIzaSy...` 형태의 키를 복사합니다. 이 값이 `GEMINI_API_KEY`입니다.
   * 기본 모델은 `gemini-3.8-flash`이며, 503(서버 과부하), 429(요청 한도 초과), 404(모델 미지원) 오류 시 `gemini-3.5-flash-lite`로 자동 전환됩니다. 무료 등급에는 일일 호출 한도가 있습니다.

![3단계: Google AI Studio 새 API 키 만들기 화면](assets/step3_gemini_apikey.png)

### 4단계. 구글 캘린더 ID 확인
1. **기본 개인 캘린더.** 별도 ID를 찾을 필요 없이 `primary`를 사용합니다.
2. **업무/학교 서브 캘린더 (선택).** 일정을 분리하려면 [Google Calendar 웹](https://calendar.google.com/)에서 원하는 이름(예: `업무 일정 (예시)`)의 서브 캘린더를 만든 뒤, 좌측 '내 캘린더'에서 대상 캘린더의 `⋮` 메뉴를 열어 `[설정 및 공유]`로 이동합니다. `캘린더 통합` 섹션에 있는 캘린더 ID(예: `c_xxx@group.calendar.google.com`)를 복사합니다.
   * 서브 캘린더를 등록하지 않고 비워두면 `primary` 단일 캘린더 모드로 동작합니다.
   * **서브 캘린더 표기 이름 변경 방법.** 제작자가 학교 업무에 맞추어 사용하므로 서브 캘린더(`WORK_CALENDAR_ID`) 일정 앞의 표기가 `[학교/업무]`로 되어 있습니다. `회사`, `프로젝트` 등 다른 명칭으로 바꾸려면 [code.js](code.js)에서 아래 부분을 수정한 뒤 웹 앱을 새 버전으로 다시 배포하세요.
     * `getGeminiSystemPrompt` (983줄): `"work"` 캘린더 분류 기준 키워드
     * `checkScheduleConflicts` (1342줄): `tag: '학교/업무'` (일정 충돌 경고 표기)
     * `registerCalendarEvents` (1383줄): `calendarNameTag = '학교/업무'` (등록 완료 메시지 표기)
     * `buildPreRegistrationPrompt` (1912줄): `const tag = (item.calendarType === 'work') ? '학교/업무' : '개인'` (사전 확인 미리보기 표기)
     * `sendMorningBriefing` (2343, 2348줄) 및 `sendTomorrowBriefing` (2473, 2478줄): `🏫 【학교/업무 일정】` 및 `• 예정된 학교/업무 일정이 없습니다.` (오늘, 내일 브리핑 표기)

   ```javascript
   // 수정 예시: '학교/업무' 표기를 '회사'로 바꾸는 경우 (code.js)

   // 1) AI 분류 기준 (983줄)
   // 수정 전: * "work": 학교, 수업, 강의, 보강, 학사일정, 장학, 교직원 회의, ...
   * "work": 회사, 미팅, 회의, 보고, 프로젝트, 외근, 출장, 세미나 등 업무와 관련된 모든 일정

   // 2) 충돌 검사 (1342줄)
   // 수정 전: if (workCal) calendarsToCheck.push({ cal: workCal, tag: '학교/업무' });
   if (workCal) calendarsToCheck.push({ cal: workCal, tag: '회사' });

   // 3) 등록 완료 메시지 (1383줄)
   // 수정 전: calendarNameTag = '학교/업무';
   calendarNameTag = '회사';

   // 4) 등록 전 미리보기 (1912줄)
   // 수정 전: const tag = (item.calendarType === 'work') ? '학교/업무' : '개인';
   const tag = (item.calendarType === 'work') ? '회사' : '개인';

   // 5) 오늘 브리핑 및 내일 브리핑 제목 (2343, 2348, 2473, 2478줄)
   // 수정 전: lines.push('🏫 【학교/업무 일정】');
   // 수정 전: lines.push('• 예정된 학교/업무 일정이 없습니다.');
   lines.push('🏢 【회사 일정】');
   lines.push('• 예정된 회사 일정이 없습니다.');
   ```

![4단계: 구글 캘린더 통합 및 캘린더 ID 확인](assets/step4_calendar_id.png)

### 5단계. GAS 프로젝트 생성 및 설정
1. **프로젝트 생성 및 코드 등록.**
   1. [Google Apps Script 대시보드](https://script.google.com/home)(또는 Google Drive에서 `새로 만들기`, `더보기`, `Google Apps Script` 순으로 이동)에서 `[새 프로젝트]`를 만듭니다.
   2. 상단 `제목 없는 프로젝트`를 클릭해 원하는 이름으로 바꿉니다 (예: `나만의 브리핑 머신 (예시)`).
   3. 기본 `Code.gs` 내용을 모두 지우고 [code.js](code.js) 전체를 붙여넣습니다.
   4. 좌측 파일 목록의 `+` 버튼을 눌러 `HTML`을 선택하고, 파일 이름을 확장자 없이 정확히 `briefing_ui`로 입력합니다(`briefing_ui.html` 자동 생성). 이 파일명은 코드에서 직접 참조하므로 그대로 유지해야 합니다.
   5. 생성된 `briefing_ui.html`의 기본 태그를 지우고 [briefing_ui.html](briefing_ui.html) 전체를 붙여넣은 뒤 저장(`Ctrl + S`)합니다.

   ![5-1단계: 새 GAS 프로젝트 파일 구성 (Code.gs, briefing_ui.html)](assets/step5_1_gas_files.png)

2. **필수 고급 서비스 추가 (`Google Tasks API`).**
   * 누락하면 할 일 조회나 등록 시 `ReferenceError: Tasks is not defined` 오류가 발생합니다.
   1. GAS 에디터 좌측 `[서비스(+)]` 버튼을 클릭합니다.
   2. `Google Tasks API`를 선택하고 버전(`v1`)과 식별자가 `Tasks`인지 확인한 뒤 `[추가]`를 클릭합니다.

   ![5-2단계: Google Tasks API 서비스 최초 추가 화면](assets/step5_2_gas_tasks_service.png)

3. **스크립트 속성(`ScriptProperties`) 등록.**
   1. 좌측 하단 `[프로젝트 설정]`(톱니바퀴 아이콘)을 열고 아래로 내려 `[스크립트 속성]`에서 `[스크립트 속성 추가]`를 클릭해 아래 표의 항목을 등록합니다.

   | 속성 키 (Key) | 필수 | 예시 / 기본값 | 설명 |
   | :--- | :---: | :--- | :--- |
   | `TELEGRAM_BOT_TOKEN` | 필수 | `7123456789:AAFlx...` | 1단계에서 발급받은 봇 토큰 |
   | `MY_CHAT_ID` | 필수 | `123456789` | 2단계에서 확인한 본인 숫자 Chat ID |
   | `GEMINI_API_KEY` | 필수 | `AIzaSy...` | 3단계에서 발급받은 Gemini API 키 |
   | `PERSONAL_CALENDAR_ID` | 선택 | `primary` | 기본 개인 캘린더 ID (미입력 시 `primary`) |
   | `WORK_CALENDAR_ID` | 선택 | `c_xxx@group.calendar.google.com` | 업무/학교 서브 캘린더 ID (비우면 단일 캘린더 모드) |
   | `WEBAPP_URL` | 선택 | `https://script.google.com/macros/s/AKfycbx.../exec` | 웹 앱 배포 URL (생략 시 `ScriptApp` 자동 감지) |

   2. 입력을 마친 뒤 `[스크립트 속성 저장]`을 클릭합니다.

   ![5-3단계: GAS 프로젝트 설정 및 스크립트 속성 입력 예시](assets/step5_3_gas_properties.png)

### 6단계. 웹 앱 배포 및 텔레그램 연동
1. **웹 앱 배포.**
   1. GAS 에디터 우측 상단의 `[배포]` 메뉴에서 `[새 배포]`를 클릭합니다.
   2. 좌측 톱니바퀴 아이콘에서 `[웹 앱]` 유형을 선택하고 아래와 같이 설정합니다.
      * **설명.** 자유롭게 입력합니다 (예: `브리핑 머신 v1.0`).
      * **다음 사용자 권한으로 실행.** `나` (본인 구글 계정)를 선택합니다.
      * **액세스 권한이 있는 사용자.** 반드시 `모든 사용자`로 설정합니다. 텔레그램 서버의 웹훅 요청을 수신하려면 `모든 사용자`가 필요하며, 실제 데이터 접근은 코드의 `MY_CHAT_ID` 검증으로 제한됩니다.
   3. `[배포]`를 클릭한 뒤 권한 승인 창이 뜨면 계정을 선택하고 `Advanced(고급)`, `Go to 프로젝트명 (unsafe)`, `Allow(허용)` 순으로 승인합니다.
   4. 발급된 웹 앱 URL(`https://script.google.com/macros/s/AKfycbx.../exec`)을 복사합니다.

   ![6-1단계: GAS 웹 앱 새 배포 설정](assets/step6_1_gas_deploy.png)

2. **텔레그램 웹훅(Webhook) 등록.**
   * **방법 A (브라우저 URL 호출).** 새 탭에 아래 주소를 입력해 접속하고 `{"ok": true, "result": true, "description": "Webhook was set"}` 응답을 확인합니다.
     ```text
     https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook?url=<WEBAPP_URL>
     ```
     예시: `https://api.telegram.org/bot7123456789:AAFlx.../setWebhook?url=https://script.google.com/macros/s/AKfycbx.../exec`
   * **방법 B (GAS 에디터 함수 실행).** 에디터 상단 함수 목록에서 `registerOfficialWebhook`을 선택해 실행합니다.
3. **채팅창 하단 메뉴 버튼(미니 웹앱) 연결.**
   1. `@BotFather`에서 `/mybots`를 입력하고 본인 봇을 선택한 뒤 `Bot Settings`, `Menu Button`, `Configure menu button` 순으로 누릅니다.
   2. 1번에서 복사한 웹 앱 URL을 전송한 뒤, 버튼에 표시할 이름(예: `스케줄 봇`)을 전송합니다.

   <img src="assets/step6_2_botfather_menu.png" alt="6-2단계: @BotFather Menu Button 설정 화면" width="680">

4. **코드 수정 시 재배포 규칙.**
   * 이후 코드를 수정하면 저장(`Ctrl + S`)만으로는 라이브 봇과 미니 웹앱에 반영되지 않습니다. `[배포]` 메뉴에서 `[배포 관리]`, 수정(연필 아이콘), 버전 `새 버전`, `[배포]` 순으로 재배포하세요.

### 최초 구동 확인
봇 채팅방에서 아래 순서대로 동작을 확인합니다.
1. `/start`를 보내 환영 메시지와 시스템 상태를 확인합니다.
2. `/스케줄봇프로필`을 보내 봇 프로필 사진 동기화를 확인합니다.
3. `/트리거확인`을 보내 자동 브리핑 타이머 상태를 점검합니다.
4. `/설정`을 보내 설정 메뉴를 확인하고, 하단 메뉴 버튼으로 미니 웹앱을 열어 아바타 표시와 아바타 터치 시 `[지금 동기화]` 동작을 확인합니다.

<p align="right"><a href="#top">맨 위로 이동</a></p>

---

<a id="architecture"></a>

## 4. 개발자 노트: 핵심 아키텍처 및 코드 구조

### 핵심 파이프라인
1. **입력 수신.** `doPost`가 텔레그램 텍스트, 공지문, 사진을 수신하고 `MY_CHAT_ID`로 1인 인증을 수행합니다.
2. **AI 분석.** `gemini-3.8-flash` 모델로 일정(`events`)과 할 일(`tasks`)을 추출하며, 503, 429, 404 오류 시 `gemini-3.5-flash-lite`로 자동 전환합니다.
3. **충돌 사전 검사.** `CalendarApp.getEvents`로 기존 개인/업무 캘린더의 시간 중복을 검사합니다.
4. **사전 확인 및 대화형 수정.** `[확인]`과 `[취소]` 인라인 버튼이 포함된 미리보기를 30분간 유지하며, 대기 중 자연어 입력이 오면 `modifyWithGemini`로 수정합니다.
5. **분리 등록 및 실행 취소.** 개인(`primary`)과 업무(`WORK_CALENDAR_ID`) 캘린더에 일정을 나누어 등록하고(다일 종일 일정 보정 포함), Google Tasks에 `[HH:mm까지]` 말머리를 붙여 할 일을 등록합니다. 등록 후 5분간 건별 `[되돌리기]`를 제공합니다.

### 주요 기능 모듈 (`code.js` 구조)
* **[PART 1] `getConfig()` / `getWebAppUrl()`.** 스크립트 속성 로드, 모델, 폴백, 타임아웃 상수 정의
* **[PART 2] `doPost(e)`.** 웹훅 라우팅, 인라인 콜백(`CONFIRM`, `CANCEL`, `UNDO:reg_*`), 명령어 전처리(대기 작업 자동 취소), 사진 수신
* **[PART 3] Gemini AI 연동.** `parseWithGemini`, `parseImageWithGemini`, `modifyWithGemini`, `callGeminiWithFallback`, `callGeminiWithRetry`
* **[PART 4] 캘린더 연동.** `checkScheduleConflicts`, `registerCalendarEvents` (단일/듀얼 캘린더 자동 전환)
* **[PART 5] Google Tasks 연동.** `registerGoogleTasks`, `getActiveTasksListMessage`(마감일순 정렬), `completeGoogleTaskByQuery`
* **[PART 6] 알림, 에러, Undo.** `saveRegistrationRecord`, `undoSpecificRegistration`(5분 연쇄 타이머), 4,096자 초과 시 분할 전송, `formatUserFriendlyError`(429 잔여 시간 파싱 등)
* **[PART 7] KST 브리핑 스케줄러.** 오늘(`sendMorningBriefing`), 내일(`sendTomorrowBriefing`), 주간(`sendWeeklyBriefing`, 빈 날짜 생략) 브리핑 및 요일별 다중 시각 연쇄 트리거
* **[PART 8] 테스트, 메뉴, 웹훅 도구.** `testBotLogic()`, `setTelegramBotMenu()`, `checkWebhookInfo()`, `registerOfficialWebhook()`, `resetTelegramWebhook()`
* **[PART 9] WebApp 미니앱 백엔드 (`doGet` & RPC).**
  * 브리핑 제어: `apiGetBriefingSettings`, `apiToggleBriefing`, `apiSaveBriefingSchedules`, `apiSendBriefingNow`
  * 할 일 대시보드: `apiGetTasks`, `apiGetMoreCompletedTasks`, `apiToggleTaskStatus`, `apiCreateTask`, `apiUpdateTask`, `apiDeleteTask`
  * 봇 프로필 아바타 동기화: `syncBotProfilePhotoFromTelegram`, `apiSyncBotProfilePhoto`, `debugBotAvatarStatus` (7KB 청크 분할 저장)

### 미니 웹앱 (`briefing_ui.html`)
* **브리핑 컨트롤 센터.** 3종 브리핑(오늘, 내일, 주간) ON/OFF 스위치, 3열 휠 타임피커 바텀시트, 요일별 예약 관리, 즉시 브리핑 발송을 제공합니다.
* **할 일 관리 대시보드.** 상태 필터 칩(전체, 오늘, 기한 지남, 기한 없음), 체크박스 낙관적 UI 및 햅틱 피드백, 상세/수정 바텀시트, 최근 완료 15건 아코디언 및 페이징 더보기를 제공합니다.
* **원형 봇 아바타.** 84px 원형 마스킹과 `localStorage`(`briefing_bot_avatar_cache`) 캐시를 적용하며, 터치 시 원터치 프로필 동기화 바텀시트를 엽니다.

<p align="right"><a href="#top">맨 위로 이동</a></p>

---

<a id="properties"></a>

## 5. 스크립트 속성 (`PropertiesService`) 규격

### 필수 및 선택 환경 변수 (GAS 프로젝트 설정에서 수동 등록)
| 속성 키 (Key) | 필수 | 예시 / 기본값 | 설명 |
| :--- | :---: | :--- | :--- |
| `TELEGRAM_BOT_TOKEN` | 필수 | `7123456789:AAFlx...` | `@BotFather`에서 발급받은 봇 토큰 |
| `MY_CHAT_ID` | 필수 | `123456789` | 허가된 사용자 본인의 텔레그램 숫자 Chat ID |
| `GEMINI_API_KEY` | 필수 | `AIzaSy...` | Google AI Studio 발급 API 키 |
| `PERSONAL_CALENDAR_ID` | 선택 | `primary` | 기본 개인 캘린더 ID (미입력 시 `primary`) |
| `WORK_CALENDAR_ID` | 선택 | `...@group.calendar.google.com` | 학교/업무 서브 캘린더 ID (비우면 단일 캘린더 모드) |
| `WEBAPP_URL` | 선택 | `https://script.google.com/.../exec` | 웹 앱 배포 URL (생략 시 `ScriptApp` 자동 감지) |

### 런타임 자동 관리 키 (수정 불필요)
* `BRIEFING_ENABLED` / `BRIEFING_TIMES` / 요일별 스케줄 키: 3종 브리핑 활성화 및 예약 상태
* `PENDING_REGISTRATION` / `PENDING_BRIEFING_ACTION`: 확인 대기 중인 작업 및 만료 정보
* `REGISTERED_RECORDS`: 건별 되돌리기(`Undo`)용 등록 ID 매핑
* `BOT_AVATAR_CHUNK_*` / `BOT_AVATAR_CHUNK_COUNT` / `BOT_AVATAR_UPDATED_AT`: 7KB 청크 분할 저장된 봇 프로필 이미지 (`localStorage` 키: `briefing_bot_avatar_cache`)

<p align="right"><a href="#top">맨 위로 이동</a></p>

---

<a id="faq"></a>

## 6. 개발·배포 준수 사항 및 트러블슈팅

### 공개 배포 전제 코딩 원칙 (필수)
본 프로젝트는 공개 배포를 전제로 개발 및 유지보수합니다. 코드 수정과 문서 작성 시 아래 세 가지 원칙을 지킵니다.
1. **민감 정보 하드코딩 금지.** API 키, 봇 토큰, Chat ID, 캘린더 ID, GAS 배포 URL(`AKfycb...`), 실제 이메일을 코드, 주석, 문서에 적지 않고 `PropertiesService.getScriptProperties()`로만 참조합니다.
2. **예시 및 테스트 데이터 더미화.** 시스템 프롬프트 예시, `testBotLogic()`, `mockTasks`에는 `https://example.com/...` 같은 가상 데이터만 사용하며, 실제 기관이나 학교 단축 URL, 실명, 내부 링크를 넣지 않습니다.
3. **로컬 경로 배제.** 문서와 주석에는 로컬 PC 절대경로(`C:\`, `E:\` 등) 대신 상대경로(`code.js`, `briefing_ui.html`)만 사용합니다.

### 개발·배포 시 주의사항
1. **새 버전 배포 필수.** 코드 저장(`Ctrl+S`)만으로는 라이브 웹훅(`doPost`)과 웹앱(`doGet`)에 반영되지 않습니다. 수정 후 `[배포]`, `[배포 관리]`, 수정(연필 아이콘), 버전 `새 버전`, `[배포]` 순으로 반영하세요.
2. **UI 및 메시지 규격.** 인라인 버튼(`확인`, `취소`, `되돌리기`)에는 이모티콘을 넣지 않고 한글만 사용하며, 텔레그램 메시지 안에 마크다운 수평선(`---`)을 쓰지 않습니다.
3. **봇 아바타 MIME 및 웹뷰 캐시.**
   * 텔레그램 파일 서버가 `application/octet-stream`을 반환할 수 있어 서버에서 `image/jpeg` 또는 `image/png`로 보정합니다.
   * 웹앱 수정 사항이 보이지 않으면 미니 웹앱 우측 상단 `⋮` 메뉴에서 `[새로고침]`을 누르거나 텔레그램 캐시를 삭제하세요.
   * 문제가 의심되면 GAS 에디터에서 `debugBotAvatarStatus()`를 실행해 청크 저장 상태를 확인할 수 있습니다.

### 자주 발생하는 문제 해결 (FAQ)
| 증상 | 원인 | 해결 방법 |
| :--- | :--- | :--- |
| 메시지를 보내도 무응답 | 웹 앱 권한 오류 또는 웹훅 미등록 | `getWebhookInfo`로 URL/오류 확인 및 GAS 배포 액세스 권한 `모든 사용자(Anyone)` 확인 |
| 할 일 처리 시 오류 또는 멈춤 | `Google Tasks API` 미추가 | GAS `[서비스(+)]`에 식별자 `Tasks`가 추가되어 있는지 확인 |
| "인가되지 않은 사용자입니다" | `MY_CHAT_ID` 불일치 | 스크립트 속성의 `MY_CHAT_ID` 숫자 값 재확인 |
| 아바타가 시계(`⏰`)로만 표시 | 프로필 사진 미동기화 | `/스케줄봇프로필` 실행 또는 웹앱 아바타 터치 후 `[지금 동기화]` |

---

<a id="roadmap"></a>

## 7. 향후 로드맵
* **Task 1.** 내일 브리핑·주간 브리핑 및 요일별 스케줄러 (완료)
* **Task 2 / 2-2 / 2-3.** 텔레그램 미니 웹앱 브리핑 컨트롤 센터, Google Tasks 통합 관리, 봇 아바타 동기화 (완료)
* **Task 3.** 노션(Notion) 3분할 대시보드(오늘 일정, 학교 업무, 주간 할 일) 단방향 뷰어 동기화 (예정)

<p align="right"><a href="#top">맨 위로 이동</a></p>
