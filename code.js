/**
 * ============================================================================
 * 프로젝트명: bv_gas_schedule_bot (Google Apps Script)
 * 파일명: Code.gs
 *
 * [공개 배포 전제 개발 원칙]
 * - 본 코드는 공개 배포를 전제로 작성됩니다.
 * - API 키, 봇 토큰, Chat ID, 캘린더 ID, 개인정보, 실제 기관/학교 URL은 절대 하드코딩하지 말고
 *   반드시 PropertiesService.getScriptProperties()를 통해 로드하세요.
 * - 테스트/프롬프트 예시에는 가상의 더미 데이터(예: https://example.com/schedule)만 사용하세요.
 *
 * [전체 코드 구조 및 파트별 역할 요약]
 * ----------------------------------------------------------------------------
 * • [PART 1] getConfig()
 *   - 역할: 스크립트 속성에 저장된 API 키·토큰·캘린더 ID 로드 및 기본 설정값 관리
 *
 * • [PART 2] doPost(e)
 *   - 역할: 텔레그램 웹훅 수신 진입점. 본인 인증 후
 *           1) 인라인 버튼 콜백 (CONFIRM, CANCEL, UNDO) 처리
 *           2) 멀티모달 입력 (사진 이미지, 캡션) 수신 ➔ Gemini Vision 자동 분석
 *           3) 명령어(/명령어, /브리핑, /할일, /완료, /되돌리기 등) 처리 및 대기 작업 자동 정리
 *           4) 신규 텍스트 및 사진 분석 ➔ 중복(충돌) 사전 감지 ➔ [사전 확인 미리보기] 제시
 *           5) 대화형 수정(modifyWithGemini) 및 타임아웃 자동 전환
 *           6) 확인 등록 ➔ 5분간 실수 되돌리기(Undo) 버튼 제공
 *
 * • [PART 3] parseWithGemini / parseImageWithGemini / modifyWithGemini
 *   - parseWithGemini: 텍스트 줄글 및 복합 학교 공지문 파싱 (HTTP 503/429 지수 백오프)
 *   - parseImageWithGemini: 텔레그램 사진(공문서, 포스터, 칠판 캡처) Base64 멀티모달 1회 파싱
 *   - modifyWithGemini: 이전 파싱 JSON 기반 대화형 수정 반영
 *
 * • [PART 4] registerCalendarEvents(events, config) & checkScheduleConflicts(events, config)
 *   - checkScheduleConflicts: 등록 전 개인/학교 캘린더 기존 일정과의 시간 중복(더블 부킹) 사전 감지 (API 소모 0회)
 *   - registerCalendarEvents: 개인/학교 서브 캘린더 분리 등록 및 생성된 Event ID 반환 (실행 취소 지원)
 *
 * • [PART 5] registerGoogleTasks(tasks) & completeGoogleTask(taskQuery)
 *   - registerGoogleTasks: Tasks 등록 및 Task ID 반환 (실행 취소 지원)
 *   - getActiveTasksListMessage: 현재 미완료 할 일 목록 번호순 조회
 *   - completeGoogleTaskByQuery: 텔레그램에서 번호 또는 제목으로 할 일 즉시 완료 처리
 *
 * • [PART 6] Undo(실행 취소) 및 미리보기/확인 메시지 빌더
 *   - saveRegistrationRecord / undoSpecificRegistration: 등록 완료 직후 5분간 원터치 실행 취소 및 만료 시 [되돌리기] 버튼 자동 정리 (연쇄 스케줄링)
 *   - buildPreRegistrationPrompt: 충돌 경고가 포함된 사전 확인 미리보기 메시지 조립
 *   - buildConfirmationMessage: 등록 완료 및 되돌리기 안내 메시지 조립
 *   - getConfirmationInlineKeyboard / getUndoInlineKeyboard
 *   - sendTelegramMessage / answerCallbackQuery / removeMessageReplyMarkup
 *   - formatUserFriendlyError: Gemini 503/429(일일 한도/잔여시간 동적 파싱)/404/401 친절 에러 변환
 *
 * • [PART 7] 오늘·내일·주간 브리핑 발송 및 요일별 다중 시각 연쇄 자동 예약 시스템 (KST +09:00 엄격 동기화)
 *   - sendMorningBriefing / sendTomorrowBriefing / sendWeeklyBriefing(빈 날짜 완전 생략)
 *   - 요일별 스케줄링(매일, 평일, 주말, 특정 요일) 및 정밀 KST 차기 도래 시각 계산 연쇄 트리거
 *   - checkCurrentTriggerStatus: 구글 서버 3종 자동 브리핑 타이머 종합 진단
 *   - 대기 상태 헬퍼 (PENDING_REGISTRATION, PENDING_BRIEFING_ACTION, LAST_REGISTERED_IDS)
 *
 * • [PART 8] testBotLogic() & setTelegramBotMenu()
 *   - testBotLogic: 텍스트 파싱, 수정, 충돌 감지, 되돌리기, 만료 판정 종합 검증
 *   - setTelegramBotMenu: 텔레그램 공식 [Menu] 버튼에 최신 명령어 동기화
 *
 * • [PART 9] WebApp 미니앱 브리핑 컨트롤 센터 백엔드 (doGet & google.script.run RPC)
 *   - doGet: briefing_ui.html 웹앱 서빙
 *   - apiGetBriefingSettings: 3종 브리핑 설정/차기시각/스케줄 일괄 조회
 *   - apiToggleBriefing: 브리핑 서비스 ON/OFF 토글
 *   - apiSaveBriefingSchedules: 스케줄 추가/수정/삭제 저장 및 트리거 재예약
 *   - apiSendBriefingNow: 오늘/내일/주간 브리핑 즉시 발송
 * ============================================================================
 */

/**
 * ----------------------------------------------------------------------------
 * [PART 1] 환경 변수(스크립트 속성) 로드 및 기본 설정 (getConfig)
 * ----------------------------------------------------------------------------
 */
function getConfig() {
  const props = PropertiesService.getScriptProperties();

  return {
    TELEGRAM_BOT_TOKEN: (props.getProperty('TELEGRAM_BOT_TOKEN') || '').trim(),
    GEMINI_API_KEY: (props.getProperty('GEMINI_API_KEY') || '').trim(),
    MY_CHAT_ID: (props.getProperty('MY_CHAT_ID') || '').trim(),
    PERSONAL_CALENDAR_ID: (props.getProperty('PERSONAL_CALENDAR_ID') || 'primary').trim(),
    WORK_CALENDAR_ID: (props.getProperty('WORK_CALENDAR_ID') || '').trim(),
    WEBAPP_URL: (props.getProperty('WEBAPP_URL') || '').trim(),
    DEFAULT_EVENT_DURATION_MIN: 60,
    PENDING_TIMEOUT_MIN: 30,
    UNDO_TIMEOUT_MIN: 5,
    GEMINI_MODEL: 'gemini-3.8-flash',
    GEMINI_FALLBACK_MODELS: ['gemini-3.5-flash-lite']
  };
}

/**
 * 배포된 WebApp URL 조회 (ScriptProperties 또는 ScriptApp 자동 감지)
 */
function getWebAppUrl() {
  const config = getConfig();
  if (config.WEBAPP_URL) {
    return config.WEBAPP_URL;
  }
  try {
    const url = ScriptApp.getService().getUrl();
    if (url && url.startsWith('http')) {
      return url;
    }
  } catch (e) { }
  return null;
}

/**
 * ----------------------------------------------------------------------------
 * [PART 2] 텔레그램 웹훅 수신 및 명령어/메시지 라우팅 (doPost)
 * ----------------------------------------------------------------------------
 */
function doPost(e) {
  if (!e || !e.postData || !e.postData.contents) {
    return HtmlService.createHtmlOutput('NO_POST_DATA');
  }

  let update = null;
  try {
    update = JSON.parse(e.postData.contents);
  } catch (parseErr) {
    console.error('JSON 파싱 오류:', parseErr);
    return HtmlService.createHtmlOutput('JSON_ERROR');
  }

  // ========================================================================
  // [1단계: 멱등성 보장] update_id 기반 텔레그램 웹훅 중복 수신 원천 차단 (CacheService)
  // ========================================================================
  if (update && update.update_id) {
    const cache = CacheService.getScriptCache();
    const cacheKey = 'upd_' + update.update_id;
    if (cache.get(cacheKey)) {
      console.warn(`[웹훅 중복 차단] 이미 처리 중이거나 완료된 update_id입니다: ${update.update_id}`);
      return HtmlService.createHtmlOutput('OK');
    }
    // 5분(300초)간 저장하여 텔레그램의 재전송 루프(1~2분 간격) 차단
    cache.put(cacheKey, '1', 300);
  }

  const config = getConfig();
  const lock = LockService.getScriptLock();
  let hasLock = false;

  try {
    // ========================================================================
    // [2단계: 동시 실행 제어] 상태값(PENDING_REGISTRATION 등) 충돌 방지 락 획득 (최대 15초)
    // ========================================================================
    hasLock = lock.tryLock(15000);
    if (!hasLock) {
      console.warn(`[동시성 제어] 다른 웹훅 작업이 진행 중이어서 락 획득 대기 초과 (update_id: ${update ? update.update_id : 'unknown'})`);
      try {
        const busyChatId = (update.message && update.message.chat && update.message.chat.id) ||
          (update.callback_query && update.callback_query.message && update.callback_query.message.chat && update.callback_query.message.chat.id);
        if (busyChatId && String(busyChatId).trim() === String(config.MY_CHAT_ID).trim()) {
          sendTelegramMessage(busyChatId, '⏳ 현재 이전 작업(AI 분석 등)을 처리 중입니다. 잠시 후 다시 시도해 주세요.');
        }
      } catch (notifyErr) {
        console.warn('동시성 안내 발송 실패:', notifyErr);
      }
      return HtmlService.createHtmlOutput('OK');
    }

    let chatId = '';
    let userText = '';
    let callbackQueryId = '';
    let callbackMessageId = null;
    let photoArray = null;

    // 1) 인라인 버튼(확인/취소/되돌리기) 탭 이벤트 수신
    if (update.callback_query) {
      const cb = update.callback_query;
      callbackQueryId = cb.id;
      chatId = String(cb.message.chat.id).trim();
      callbackMessageId = cb.message.message_id;

      if (cb.data === 'CONFIRM') {
        userText = '확인';
      } else if (cb.data === 'CANCEL') {
        userText = '취소';
      } else if (cb.data === 'UNDO' || cb.data.startsWith('UNDO:')) {
        const undoRegId = cb.data.startsWith('UNDO:') ? cb.data.substring(5) : '';
        answerCallbackQuery(callbackQueryId, '해당 건 등록 취소 처리 중...');
        if (callbackMessageId) {
          removeMessageReplyMarkup(chatId, callbackMessageId);
        }
        const undoResult = undoSpecificRegistration(undoRegId, config);
        sendTelegramMessage(chatId, undoResult);
        return HtmlService.createHtmlOutput('OK');
      }
    } else if (update.message) {
      chatId = String(update.message.chat.id).trim();

      // 사진(이미지) 첨부 여부 확인 (멀티모달)
      if (update.message.photo && update.message.photo.length > 0) {
        photoArray = update.message.photo;
        const caption = update.message.caption || '';
        userText = caption.replace(/@\w+/g, '').trim();
      } else if (update.message.text) {
        // 일반 텍스트 메시지 수신
        const rawText = update.message.text.trim();
        userText = rawText.replace(/@\w+/g, '').trim();
      } else {
        return HtmlService.createHtmlOutput('OK');
      }
    } else {
      return HtmlService.createHtmlOutput('OK');
    }

    // [보안 필터] 등록된 본인 Chat ID가 아니면 차단
    if (config.MY_CHAT_ID && chatId !== config.MY_CHAT_ID) {
      console.warn(`허가되지 않은 접근 차단됨 (Chat ID: ${chatId})`);
      return HtmlService.createHtmlOutput('UNAUTHORIZED');
    }

    // ========================================================================
    // [명령어 전처리] 새로운 슬래시(/) 명령어 실행 시 이전 대기 작업 자동 정리 및 안내
    // (/확인, /취소, /되돌리기 제외)
    // ========================================================================
    if (userText.startsWith('/') && !['/확인', '/취소', '/되돌리기'].includes(userText)) {
      checkAndClearPendingOnCommand(chatId);
    }

    // ========================================================================
    // [명령어 1] /명령어, /help, /menu : 전체 명령어 가이드 안내
    // ⚠️ [중요 연동 안내] 본 명령어 안내문을 수정하실 때는 파일 하단 [PART 8]의
    //     setTelegramBotMenu() 함수 내 commands 배열도 반드시 동일하게 갱신해 주세요.
    // ========================================================================
    if (userText === '/명령어' || userText === '/help' || userText === '/menu') {
      const helpMsg = [
        '📖 【사용 가능한 명령어 안내】',
        '',
        '🔹 [즉시 조회]',
        '• /브리핑 (/briefing) : 오늘의 일정 및 일간·주간 할 일 즉시 조회',
        '• /내일브리핑 (/tbriefing) : 내일의 일정 및 할 일 사전 조회',
        '• /주간브리핑 (/wbriefing) : 향후 7일간의 일정·할 일 주간 종합 조회 (빈 날짜 생략)',
        '• /할일 (/tasks) : 현재 미완료 상태인 할 일 목록 번호순 조회',
        '• /완료 [번호/이름] : 텔레그램에서 할 일 즉시 완료 처리 (예: /완료 1)',
        '',
        '🔹 [오늘 브리핑 관리]',
        '• /브리핑시작 (/briefing_on) : 오늘 브리핑 자동 발송 켜기 (ON)',
        '• /브리핑중지 (/briefing_off) : 오늘 브리핑 자동 발송 일시 정지 (OFF)',
        '• /브리핑목록 (/briefing_list) : 설정된 오늘 브리핑 시각 및 상태 확인',
        '• /브리핑추가 HH:mm [요일] (/briefing_add) : 새 예약 추가 (예: /브리핑추가 07:30 월,화)',
        '• /브리핑삭제 HH:mm [요일] (/briefing_delete) : 예약 삭제 (예: /브리핑삭제 07:30 또는 /브리핑삭제 07:30 목)',
        '',
        '🔹 [내일 브리핑 관리]',
        '• /내일브리핑시작 (/tbriefing_on) : 내일 브리핑 자동 발송 켜기 (ON)',
        '• /내일브리핑중지 (/tbriefing_off) : 내일 브리핑 자동 발송 일시 정지 (OFF)',
        '• /내일브리핑목록 (/tbriefing_list) : 설정된 내일 브리핑 시각 및 상태 확인',
        '• /내일브리핑추가 HH:mm [요일] (/tbriefing_add) : 내일 예약 추가 (예: /내일브리핑추가 20:00 평일)',
        '• /내일브리핑삭제 HH:mm [요일] (/tbriefing_delete) : 내일 예약 삭제',
        '',
        '🔹 [주간 브리핑 관리]',
        '• /주간브리핑시작 (/wbriefing_on) : 주간 브리핑 자동 발송 켜기 (ON)',
        '• /주간브리핑중지 (/wbriefing_off) : 주간 브리핑 자동 발송 일시 정지 (OFF)',
        '• /주간브리핑목록 (/wbriefing_list) : 설정된 주간 브리핑 시각 및 상태 확인',
        '• /주간브리핑추가 HH:mm [요일] (/wbriefing_add) : 주간 예약 추가 (예: /주간브리핑추가 08:00 월)',
        '• /주간브리핑삭제 HH:mm [요일] (/wbriefing_delete) : 주간 예약 삭제',
        '',
        '🔹 [시스템 및 설정]',
        '• /설정 (/브리핑설정, /settings) : 미니앱 브리핑 설정 센터 열기 (인라인 버튼)',
        '• /스케줄봇프로필 (/bot_profile) : 텔레그램 봇 프로필 사진을 웹앱 아바타로 수동 동기화',
        '• /트리거확인 (/trigger) : 구글 서버의 3종 자동 발송 타이머 상태 종합 점검',
        '• /start 또는 /id : 봇 연결 상태 및 본인 Chat ID 확인',
        '',
        '⏰ 【브리핑 추가 / 삭제 시 요일 지정 팁】',
        '• [요일 생략 / 매일 입력]:',
        '  - 요일을 비워두거나 "매일"을 입력하면 월~일(매일)로 자동 지정됩니다.',
        '  - 추가 예: /브리핑추가 07:30 ➔ 매일 07:30 등록',
        '  - 삭제 예: /브리핑삭제 07:30 ➔ 07:30에 등록된 모든 요일 예약 일괄 삭제',
        '• [특정 요일 지정 / 부분 삭제]:',
        '  - 원하는 요일만 골라서 등록하거나 부분 삭제할 수 있습니다.',
        '  - 자유로운 입력 형식: `월,화`, `월화`, `월요일`, `평일`(월~금), `주말`(토,일)',
        '  - 추가 예: /브리핑추가 07:30 월화 또는 /내일브리핑추가 20:00 평일',
        '  - 부분 삭제 예: 15:30에 여러 요일이 등록되어 있을 때 /브리핑삭제 15:30 목 입력 시 목요일만 삭제되고 나머지 요일 유지',
        '• [동일 시각 요일 병합]:',
        '  - 이미 등록된 시각에 새로운 요일을 추가하면 기존 요일에 자동으로 합쳐집니다.',
        '',
        '💡 사진 및 텍스트 공지문 입력:',
        '• 공문서/포스터 사진을 그대로 보내시거나 줄글 텍스트를 복사해 보내시면 AI가 일정과 할 일로 자동 분리해 미리보기를 보여드립니다.',
        '• 등록 후 5분간 알림 하단의 [되돌리기] 버튼으로 언제든 실행 취소가 가능합니다.'
      ].join('\n');

      sendTelegramMessage(chatId, helpMsg);
      return HtmlService.createHtmlOutput('OK');
    }

    // ========================================================================
    // [명령어 2] /start 또는 /id : 시작 안내
    // ========================================================================
    if (userText === '/start' || userText === '/id') {
      const startMsg = [
        '👋 안녕하세요! [bv_gas_schedule_bot]이 정상 작동 중입니다.',
        `• 내 Chat ID: ${chatId}`,
        '',
        '💡 사용법이 궁금하시면 /명령어 를 입력해 보세요.'
      ].join('\n');

      sendTelegramMessage(chatId, startMsg);
      return HtmlService.createHtmlOutput('OK');
    }

    // ========================================================================
    // [명령어 3] 즉시 브리핑 조회 (오늘 / 내일 / 주간)
    // ========================================================================
    if (userText === '/브리핑' || userText === '/briefing') {
      sendMorningBriefing();
      return HtmlService.createHtmlOutput('OK');
    }

    if (userText === '/내일브리핑' || userText === '/tbriefing' || userText === '/briefing_tomorrow') {
      sendTomorrowBriefing();
      return HtmlService.createHtmlOutput('OK');
    }

    if (userText === '/주간브리핑' || userText === '/wbriefing' || userText === '/briefing_weekly') {
      sendWeeklyBriefing();
      return HtmlService.createHtmlOutput('OK');
    }

    // ========================================================================
    // [명령어 4] /할일 또는 /tasks : 미완료 할 일 목록 및 번호 조회
    // ========================================================================
    if (userText === '/할일' || userText === '/tasks' || userText === '/todo') {
      const taskListMsg = getActiveTasksListMessage();
      sendTelegramMessage(chatId, taskListMsg);
      return HtmlService.createHtmlOutput('OK');
    }

    // ========================================================================
    // [명령어 5] /완료 [번호/제목] : 할 일 완료 처리
    // ========================================================================
    if (userText.startsWith('/완료')) {
      const query = userText.replace(/^\/완료\s*/, '').trim();

      if (!query) {
        sendTelegramMessage(chatId, '💡 완료할 할 일의 번호나 제목을 함께 입력해 주세요.\n• 예: /완료 1 또는 /완료 공개수업 지도안\n• 목록 확인: /할일');
        return HtmlService.createHtmlOutput('OK');
      }

      const resultMsg = completeGoogleTaskByQuery(query);
      sendTelegramMessage(chatId, resultMsg);
      return HtmlService.createHtmlOutput('OK');
    }

    // ========================================================================
    // [되돌리기 안내] /되돌리기 명령어 입력 시 안내 (버튼 전용 기능으로 운영)
    // ========================================================================
    if (userText === '/되돌리기' || userText === '/undo' || userText === '되돌리기') {
      sendTelegramMessage(chatId, '💡 되돌리기는 특정 등록 건의 혼선을 방지하기 위해 등록 완료 메시지 하단의 [되돌리기] 버튼을 누르시면 해당 건만 정확히 취소됩니다.');
      return HtmlService.createHtmlOutput('OK');
    }

    // ========================================================================
    // [명령어 7] 스케줄러 시작 (오늘 / 내일 / 주간)
    // ========================================================================
    if (userText === '/브리핑시작' || userText === '/briefing_on' || userText === '/briefing_start') {
      setBriefingEnabled(true);
      const nextTime = scheduleNextBriefingTrigger();
      const scheds = getBriefingSchedules();

      const startMsg = [
        '🟢 【오늘 브리핑 서비스가 시작되었습니다】',
        '',
        `• 등록된 스케줄:\n${formatScheduleList(scheds).join('\n') || '  (없음)'}`,
        `• 다음 브리핑 예정: ${nextTime}`,
        '',
        '지정하신 시각이 되면 오늘의 일정과 할 일 브리핑이 텔레그램으로 자동 발송됩니다.'
      ].join('\n');

      sendTelegramMessage(chatId, startMsg);
      return HtmlService.createHtmlOutput('OK');
    }

    if (userText === '/내일브리핑시작' || userText === '/tbriefing_on' || userText === '/tbriefing_start') {
      setTomorrowBriefingEnabled(true);
      const nextTime = scheduleNextTomorrowBriefingTrigger();
      const scheds = getTomorrowBriefingSchedules();

      const startMsg = [
        '🟢 【내일 브리핑 서비스가 시작되었습니다】',
        '',
        `• 등록된 스케줄:\n${formatScheduleList(scheds).join('\n') || '  (없음)'}`,
        `• 다음 브리핑 예정: ${nextTime}`,
        '',
        '지정하신 시각이 되면 내일의 일정과 할 일 브리핑이 텔레그램으로 자동 발송됩니다.'
      ].join('\n');

      sendTelegramMessage(chatId, startMsg);
      return HtmlService.createHtmlOutput('OK');
    }

    if (userText === '/주간브리핑시작' || userText === '/wbriefing_on' || userText === '/wbriefing_start') {
      setWeeklyBriefingEnabled(true);
      const nextTime = scheduleNextWeeklyBriefingTrigger();
      const scheds = getWeeklyBriefingSchedules();

      const startMsg = [
        '🟢 【주간 브리핑 서비스가 시작되었습니다】',
        '',
        `• 등록된 스케줄:\n${formatScheduleList(scheds).join('\n') || '  (없음)'}`,
        `• 다음 브리핑 예정: ${nextTime}`,
        '',
        '지정하신 시각이 되면 향후 7일간의 주간 종합 브리핑이 텔레그램으로 자동 발송됩니다.'
      ].join('\n');

      sendTelegramMessage(chatId, startMsg);
      return HtmlService.createHtmlOutput('OK');
    }

    // ========================================================================
    // [명령어 8] 스케줄러 중지 (오늘 / 내일 / 주간)
    // ========================================================================
    if (userText === '/브리핑중지' || userText === '/브리핑정지' || userText === '/briefing_off' || userText === '/briefing_stop') {
      setBriefingEnabled(false);
      scheduleNextBriefingTrigger();
      const scheds = getBriefingSchedules();

      const stopMsg = [
        '⏸️ 【오늘 브리핑 서비스가 일시 중지되었습니다】',
        '',
        `• 기존 등록 스케줄 목록은 안전하게 보존됩니다.`,
        '• 구글 서버의 오늘 브리핑 자동 발송 타이머가 해제되었습니다.'
      ].join('\n');

      sendTelegramMessage(chatId, stopMsg);
      return HtmlService.createHtmlOutput('OK');
    }

    if (userText === '/내일브리핑중지' || userText === '/내일브리핑정지' || userText === '/tbriefing_off' || userText === '/tbriefing_stop') {
      setTomorrowBriefingEnabled(false);
      scheduleNextTomorrowBriefingTrigger();

      const stopMsg = [
        '⏸️ 【내일 브리핑 서비스가 일시 중지되었습니다】',
        '',
        `• 기존 등록 스케줄 목록은 안전하게 보존됩니다.`,
        '• 구글 서버의 내일 브리핑 자동 발송 타이머가 해제되었습니다.'
      ].join('\n');

      sendTelegramMessage(chatId, stopMsg);
      return HtmlService.createHtmlOutput('OK');
    }

    if (userText === '/주간브리핑중지' || userText === '/주간브리핑정지' || userText === '/wbriefing_off' || userText === '/wbriefing_stop') {
      setWeeklyBriefingEnabled(false);
      scheduleNextWeeklyBriefingTrigger();

      const stopMsg = [
        '⏸️ 【주간 브리핑 서비스가 일시 중지되었습니다】',
        '',
        `• 기존 등록 스케줄 목록은 안전하게 보존됩니다.`,
        '• 구글 서버의 주간 브리핑 자동 발송 타이머가 해제되었습니다.'
      ].join('\n');

      sendTelegramMessage(chatId, stopMsg);
      return HtmlService.createHtmlOutput('OK');
    }

    // ========================================================================
    // [명령어 9] 스케줄러 목록 확인 (오늘 / 내일 / 주간)
    // ========================================================================
    if (userText === '/브리핑목록' || userText === '/briefing_list') {
      const scheds = getBriefingSchedules();
      const isEnabled = isBriefingEnabled();
      const statusTag = isEnabled ? '🟢 가동 중 (ON)' : '🔴 일시 중지 (OFF)';

      let lines = [
        '⏰ 【오늘 브리핑 설정 현황】',
        `• 현재 상태: ${statusTag}`,
        '',
        '• 등록된 스케줄 목록:',
        ...(formatScheduleList(scheds).length > 0 ? formatScheduleList(scheds) : ['  (등록된 브리핑 없음)']),
        '',
        '• 추가: /브리핑추가 HH:mm [요일] (예: /브리핑추가 07:30 월,화)',
        '• 삭제: /브리핑삭제 HH:mm [요일] (예: /브리핑삭제 07:30)',
        '• 제어: /브리핑시작, /브리핑중지'
      ];

      sendTelegramMessage(chatId, lines.join('\n'));
      return HtmlService.createHtmlOutput('OK');
    }

    if (userText === '/내일브리핑목록' || userText === '/tbriefing_list') {
      const scheds = getTomorrowBriefingSchedules();
      const isEnabled = isTomorrowBriefingEnabled();
      const statusTag = isEnabled ? '🟢 가동 중 (ON)' : '🔴 일시 중지 (OFF)';

      let lines = [
        '🌙 【내일 브리핑 설정 현황】',
        `• 현재 상태: ${statusTag}`,
        '',
        '• 등록된 스케줄 목록:',
        ...(formatScheduleList(scheds).length > 0 ? formatScheduleList(scheds) : ['  (등록된 브리핑 없음)']),
        '',
        '• 추가: /내일브리핑추가 HH:mm [요일] (예: /내일브리핑추가 20:00 평일)',
        '• 삭제: /내일브리핑삭제 HH:mm [요일]',
        '• 제어: /내일브리핑시작, /내일브리핑중지'
      ];

      sendTelegramMessage(chatId, lines.join('\n'));
      return HtmlService.createHtmlOutput('OK');
    }

    if (userText === '/주간브리핑목록' || userText === '/wbriefing_list') {
      const scheds = getWeeklyBriefingSchedules();
      const isEnabled = isWeeklyBriefingEnabled();
      const statusTag = isEnabled ? '🟢 가동 중 (ON)' : '🔴 일시 중지 (OFF)';

      let lines = [
        '📅 【주간 브리핑 설정 현황】',
        `• 현재 상태: ${statusTag}`,
        '',
        '• 등록된 스케줄 목록:',
        ...(formatScheduleList(scheds).length > 0 ? formatScheduleList(scheds) : ['  (등록된 브리핑 없음)']),
        '',
        '• 추가: /주간브리핑추가 HH:mm [요일] (예: /주간브리핑추가 08:00 월)',
        '• 삭제: /주간브리핑삭제 HH:mm [요일]',
        '• 제어: /주간브리핑시작, /주간브리핑중지'
      ];

      sendTelegramMessage(chatId, lines.join('\n'));
      return HtmlService.createHtmlOutput('OK');
    }

    // ========================================================================
    // [명령어 10] /트리거확인 : 구글 서버의 실제 물리적 트리거 등록 상태 확인
    // ========================================================================
    if (userText === '/트리거확인' || userText === '/trigger') {
      const statusText = checkCurrentTriggerStatus();
      sendTelegramMessage(chatId, statusText);
      return HtmlService.createHtmlOutput('OK');
    }

    // ========================================================================
    // [명령어 10-1] /설정, /브리핑설정, /settings : 미니앱 브리핑 설정 센터 열기
    // ========================================================================
    if (userText === '/설정' || userText === '/브리핑설정' || userText === '/settings') {
      const webAppUrl = getWebAppUrl();
      if (!webAppUrl) {
        sendTelegramMessage(chatId, '⚠️ 웹 앱 URL이 설정되지 않았습니다. Google Apps Script에서 웹 앱 배포 후 스크립트 속성에 WEBAPP_URL을 등록해 주세요.');
        return HtmlService.createHtmlOutput('OK');
      }

      const msg = [
        '⚙️ 【브리핑 설정 센터】',
        '',
        '스마트폰 화면에서 터치와 휠 스크롤로 브리핑 예약 시각을 추가·수정하고, 즉시 발송을 제어할 수 있습니다.',
        '',
        '👉 아래 [브리핑 설정 열기] 버튼을 눌러주세요.'
      ].join('\n');

      const replyMarkup = {
        inline_keyboard: [
          [
            {
              text: '브리핑 설정 열기',
              web_app: { url: webAppUrl }
            }
          ]
        ]
      };

      sendTelegramMessage(chatId, msg, replyMarkup);
      return HtmlService.createHtmlOutput('OK');
    }

    // ========================================================================
    // [명령어 10-2] /스케줄봇프로필, /봇프로필동기화 : 웹앱 봇 프로필 사진 수동 동기화
    // ========================================================================
    if (userText === '/스케줄봇프로필' || userText === '/봇프로필동기화' || userText === '/봇프로필' || userText === '/sync_bot_avatar' || userText === '/bot_profile') {
      const res = syncBotProfilePhotoFromTelegram();
      if (res.success) {
        if (res.hasPhoto) {
          sendTelegramMessage(chatId, `✅ ${res.message}\n\n👉 웹앱을 열어 확인해 보세요.`);
        } else {
          sendTelegramMessage(chatId, `ℹ️ 텔레그램 봇에 등록된 프로필 사진이 없습니다.\n(BotFather에서 /setuserpic으로 사진을 등록한 뒤 다시 실행해 보세요.)\n\n👉 웹앱에는 기본 시계 이모티콘(⏰)이 유지됩니다.`);
        }
      } else {
        sendTelegramMessage(chatId, `⚠️ ${res.message}`);
      }
      return HtmlService.createHtmlOutput('OK');
    }

    // ========================================================================
    // [명령어 11] 브리핑 시간/요일 추가 (오늘 / 내일 / 주간)
    // ========================================================================
    if (userText.startsWith('/브리핑추가') || userText.startsWith('/briefing_add')) {
      handleBriefingAddCommand(chatId, userText, 'TODAY', config);
      return HtmlService.createHtmlOutput('OK');
    }

    if (userText.startsWith('/내일브리핑추가') || userText.startsWith('/tbriefing_add')) {
      handleBriefingAddCommand(chatId, userText, 'TOMORROW', config);
      return HtmlService.createHtmlOutput('OK');
    }

    if (userText.startsWith('/주간브리핑추가') || userText.startsWith('/wbriefing_add')) {
      handleBriefingAddCommand(chatId, userText, 'WEEKLY', config);
      return HtmlService.createHtmlOutput('OK');
    }

    // ========================================================================
    // [명령어 12] 브리핑 시간/요일 삭제 (오늘 / 내일 / 주간)
    // ========================================================================
    if (userText.startsWith('/브리핑삭제') || userText.startsWith('/briefing_delete')) {
      handleBriefingDeleteCommand(chatId, userText, 'TODAY', config);
      return HtmlService.createHtmlOutput('OK');
    }

    if (userText.startsWith('/내일브리핑삭제') || userText.startsWith('/tbriefing_delete')) {
      handleBriefingDeleteCommand(chatId, userText, 'TOMORROW', config);
      return HtmlService.createHtmlOutput('OK');
    }

    if (userText.startsWith('/주간브리핑삭제') || userText.startsWith('/wbriefing_delete')) {
      handleBriefingDeleteCommand(chatId, userText, 'WEEKLY', config);
      return HtmlService.createHtmlOutput('OK');
    }

    // ========================================================================
    // [대화 확인] "확인", "네", 버튼 탭 등 입력 시 대기 작업 최종 등록
    // ========================================================================
    const isConfirmInput = ['확인', '네', '/확인', '✅ 확인', '✅확인', 'ㅇㅇ', '응', 'ok', 'OK'].includes(userText);
    const isCancelInput = ['취소', '/취소', '❌ 취소', '❌취소', 'ㄴㄴ', '아니', '그만'].includes(userText);

    if (isConfirmInput) {
      if (callbackQueryId) {
        answerCallbackQuery(callbackQueryId, '확인 처리 중...');
      }
      if (callbackMessageId) {
        removeMessageReplyMarkup(chatId, callbackMessageId);
      }

      // 1. 대기 중인 [일정/할 일 등록] 작업이 있는 경우 최종 등록 진행
      const pendingReg = getPendingRegistration();
      if (pendingReg) {
        if (isPendingExpired(pendingReg, config.PENDING_TIMEOUT_MIN)) {
          if (pendingReg._messageId) {
            removeMessageReplyMarkup(chatId, pendingReg._messageId);
          }
          clearPendingRegistration();
          const timeoutMsg = [
            `⌛ 이전 확인 대기 시간(${config.PENDING_TIMEOUT_MIN}분)이 초과되어 등록 작업이 자동으로 취소되었습니다.`,
            '',
            '등록을 원하시면 일정이나 할 일을 다시 입력해 주세요.'
          ].join('\n');
          sendTelegramMessage(chatId, timeoutMsg);
          return HtmlService.createHtmlOutput('OK');
        }

        const eventResults = registerCalendarEvents(pendingReg.events || [], config);
        const taskResults = registerGoogleTasks(pendingReg.tasks || []);

        // 등록 확정 시 이전 확인 대기 메시지의 [확인]/[취소] 버튼 제거
        if (pendingReg._messageId) {
          removeMessageReplyMarkup(chatId, pendingReg._messageId);
        }
        clearPendingRegistration();

        // [되돌리기 안전장치] 등록 완료된 건의 고유 ID를 발급하여 해당 알림 메시지에 전용 되돌리기 버튼 부착
        const regId = saveRegistrationRecord(eventResults.registeredEvents, taskResults.registeredTasks, chatId);

        const successMsg = buildConfirmationMessage(eventResults.summary, taskResults.summary);
        const undoMsgId = sendTelegramMessage(chatId, successMsg, getUndoInlineKeyboard(regId));
        if (undoMsgId) {
          updateRegistrationRecordMessage(regId, chatId, undoMsgId);
          scheduleUndoTimeoutTrigger(config.UNDO_TIMEOUT_MIN || 5);
        }
        return HtmlService.createHtmlOutput('OK');
      }

      // 2. 대기 중인 [브리핑 시간 추가/삭제] 작업이 있는 경우 처리
      const pendingBriefing = getPendingAction();
      if (pendingBriefing) {
        if (isPendingExpired(pendingBriefing, config.PENDING_TIMEOUT_MIN)) {
          if (pendingBriefing._messageId) {
            removeMessageReplyMarkup(chatId, pendingBriefing._messageId);
          }
          clearPendingAction();
          const timeoutMsg = [
            `⌛ 브리핑 시간 변경 대기 시간(${config.PENDING_TIMEOUT_MIN}분)이 초과되어 작업이 자동으로 취소되었습니다.`,
            '',
            '변경을 원하시면 다시 브리핑 추가 또는 삭제 명령어를 입력해 주세요.'
          ].join('\n');
          sendTelegramMessage(chatId, timeoutMsg);
          return HtmlService.createHtmlOutput('OK');
        }

        const category = pendingBriefing.category || 'TODAY';
        const targetSchedules = pendingBriefing.targetSchedules || [];
        let catName = '오늘 브리핑';
        let nextTime = '';
        let isEnabled = true;
        let onCommand = '/브리핑시작';

        if (category === 'TOMORROW') {
          catName = '내일 브리핑';
          saveTomorrowBriefingSchedules(targetSchedules);
          nextTime = scheduleNextTomorrowBriefingTrigger();
          isEnabled = isTomorrowBriefingEnabled();
          onCommand = '/내일브리핑시작';
        } else if (category === 'WEEKLY') {
          catName = '주간 브리핑';
          saveWeeklyBriefingSchedules(targetSchedules);
          nextTime = scheduleNextWeeklyBriefingTrigger();
          isEnabled = isWeeklyBriefingEnabled();
          onCommand = '/주간브리핑시작';
        } else {
          catName = '오늘 브리핑';
          saveBriefingSchedules(targetSchedules);
          nextTime = scheduleNextBriefingTrigger();
          isEnabled = isBriefingEnabled();
          onCommand = '/브리핑시작';
        }

        if (pendingBriefing._messageId) {
          removeMessageReplyMarkup(chatId, pendingBriefing._messageId);
        }
        clearPendingAction();

        const actionText = (pendingBriefing.action === 'ADD') ? '추가' : '삭제';
        const listStr = formatScheduleList(targetSchedules).join('\n') || '  (등록된 브리핑 없음)';
        const nextInfo = isEnabled
          ? `• 다음 자동 발송 예정: ${nextTime || '없음'}`
          : `• 알림: 현재 ${catName}이 일시 중지(OFF) 상태입니다. 시작하시려면 ${onCommand} 을 입력해 주세요.`;

        const successNotice = [
          `✅ ${catName} 설정이 성공적으로 ${actionText}되었습니다!`,
          '',
          '• 변경 후 전체 스케줄:',
          listStr,
          '',
          nextInfo
        ].join('\n');

        sendTelegramMessage(chatId, successNotice);
        return HtmlService.createHtmlOutput('OK');
      }

      sendTelegramMessage(chatId, 'ℹ️ 다른 작업이 진행되어 이미 취소되었거나 유효시간이 만료된 작업입니다.');
      return HtmlService.createHtmlOutput('OK');
    }

    // ========================================================================
    // [대화 취소] "취소", 버튼 탭 등 입력 시 모든 대기 작업 초기화
    // ========================================================================
    if (isCancelInput) {
      if (callbackQueryId) {
        answerCallbackQuery(callbackQueryId, '취소되었습니다.');
      }
      if (callbackMessageId) {
        removeMessageReplyMarkup(chatId, callbackMessageId);
      }

      const hasReg = getPendingRegistration();
      const hasBriefing = getPendingAction();

      if (hasReg && hasReg._messageId) {
        removeMessageReplyMarkup(chatId, hasReg._messageId);
      }
      if (hasBriefing && hasBriefing._messageId) {
        removeMessageReplyMarkup(chatId, hasBriefing._messageId);
      }

      if (hasReg || hasBriefing) {
        clearPendingRegistration();
        clearPendingAction();
        sendTelegramMessage(chatId, '🚫 요청하신 등록/변경 작업이 취소되었습니다.');
      } else {
        sendTelegramMessage(chatId, 'ℹ️ 현재 진행 중이거나 대기 중인 작업이 없습니다.');
      }
      return HtmlService.createHtmlOutput('OK');
    }

    // ========================================================================
    // [안전 가드] 슬래시(/)로 시작하는 미지원 명령어 차단
    // ========================================================================
    if (userText.startsWith('/')) {
      sendTelegramMessage(chatId, '🤔 알 수 없는 명령어입니다.\n\n사용 가능한 명령어 목록을 보시려면 /명령어 를 입력해 주세요.');
      return HtmlService.createHtmlOutput('OK');
    }

    // ========================================================================
    // [브리핑 대기 정리] 브리핑 추가/삭제 대기 중에 일반 문장을 입력한 경우 브리핑 작업 자동 취소
    // ========================================================================
    const pendingBriefingOnText = getPendingAction();
    if (pendingBriefingOnText) {
      if (pendingBriefingOnText._messageId) {
        removeMessageReplyMarkup(chatId, pendingBriefingOnText._messageId);
      }
      clearPendingAction();
      sendTelegramMessage(
        chatId,
        'ℹ️ 새로운 내용이 입력되어, 이전에 대기 중이던 [브리핑 추가/삭제] 작업이 자동으로 취소되었습니다.'
      );
    }

    // ========================================================================
    // [확인 대화 분기] 이미 대기 중인 등록 건(PENDING_REGISTRATION)이 있는 상태에서
    // 사용자가 일반 문장(예: "시간 3시로 바꿔줘", "학교 일정으로 변경")을 입력한 경우
    // ➔ [자연어 대화형 수정 요청]으로 처리하여 기존 데이터 업데이트!
    // (사진이 새로 들어온 경우는 새로운 분석으로 처리)
    // ========================================================================
    const pendingReg = getPendingRegistration();
    if (pendingReg && !photoArray) {
      if (isPendingExpired(pendingReg, config.PENDING_TIMEOUT_MIN)) {
        if (pendingReg._messageId) {
          removeMessageReplyMarkup(chatId, pendingReg._messageId);
        }
        clearPendingRegistration();
        const timeoutNotice = [
          `⌛ 이전 확인 대기 시간(${config.PENDING_TIMEOUT_MIN}분)이 초과되어 기존 작업이 자동으로 취소되었습니다.`,
          '👉 새로 보내주신 내용을 바탕으로 일정과 할 일을 분석합니다.'
        ].join('\n');
        sendTelegramMessage(chatId, timeoutNotice);
      } else {
        // [중복 텍스트 가드] 직전 등록 요청 원본 텍스트와 100% 동일한 문장이 들어온 경우
        // (네트워크 재전송 또는 동일 메시지 단순 중복 입력 시 불필요한 modifyWithGemini 변형 방지)
        if (pendingReg._rawText && pendingReg._rawText === userText) {
          sendTelegramMessage(
            chatId,
            'ℹ️ 이미 동일한 내용의 [일정 및 할 일 등록 확인] 대기 작업이 진행 중입니다.\n위 메시지의 [확인] 또는 [취소] 버튼을 눌러 작업을 완료해 주세요.'
          );
          return HtmlService.createHtmlOutput('OK');
        }

        // 이전 미리보기 메시지의 [확인]/[취소] 버튼 먼저 제거하여 이전 버튼 비활성화
        if (pendingReg._messageId) {
          removeMessageReplyMarkup(chatId, pendingReg._messageId);
        }

        sendTelegramMessage(chatId, '✏️ 요청하신 수정 사항을 반영하고 있습니다...');
        const updatedData = modifyWithGemini(pendingReg, userText, config);

        const hasEvents = updatedData.events && updatedData.events.length > 0;
        const hasTasks = updatedData.tasks && updatedData.tasks.length > 0;

        if (!hasEvents && !hasTasks) {
          clearPendingRegistration();
          sendTelegramMessage(chatId, '🗑️ 수정 결과 등록할 일정이나 할 일이 모두 삭제되어 작업이 취소되었습니다.');
          return HtmlService.createHtmlOutput('OK');
        }

        // 일정 충돌 사전 검사
        const conflicts = checkScheduleConflicts(updatedData.events || [], config);

        const previewPrompt = buildPreRegistrationPrompt(updatedData.events || [], updatedData.tasks || [], config, true, conflicts, updatedData._fallbackInfo);
        const sentMsgId = sendTelegramMessage(chatId, previewPrompt, getConfirmationInlineKeyboard());
        setPendingRegistration(updatedData, sentMsgId, chatId, userText);
        return HtmlService.createHtmlOutput('OK');
      }
    }

    // ========================================================================
    // [핵심 기능 1: 멀티모달] 사진(이미지) 수신 시 Gemini Vision 분석
    // ========================================================================
    let parsedData = null;

    if (photoArray && photoArray.length > 0) {
      // 새로운 사진 수신 시 이전에 대기 중이던 등록/브리핑 작업 버튼 제거 및 정리
      const existingReg = getPendingRegistration();
      if (existingReg && existingReg._messageId) {
        removeMessageReplyMarkup(chatId, existingReg._messageId);
      }
      clearPendingRegistration();

      const existingBriefing = getPendingAction();
      if (existingBriefing && existingBriefing._messageId) {
        removeMessageReplyMarkup(chatId, existingBriefing._messageId);
      }
      clearPendingAction();

      sendTelegramMessage(chatId, '🖼️ 사진을 수신했습니다. 이미지 내 공문/일정 내용을 분석하고 있습니다...');

      // 가장 큰 해상도의 사진 선택 (배열의 마지막 항목)
      const bestPhoto = photoArray[photoArray.length - 1];
      const imageBlob = downloadTelegramFile(bestPhoto.file_id, config);

      parsedData = parseImageWithGemini(imageBlob, userText, config);
    } else {
      // ========================================================================
      // [핵심 기능 2: 텍스트] 신규 줄글 및 복합 공지문 텍스트 분석
      // ========================================================================
      parsedData = parseWithGemini(userText, config);
    }

    const hasEvents = parsedData.events && parsedData.events.length > 0;
    const hasTasks = parsedData.tasks && parsedData.tasks.length > 0;

    if (!hasEvents && !hasTasks) {
      const fbNotice = parsedData._fallbackInfo
        ? `\n\n🔄 [AI 모델 자동 우회] ${parsedData._fallbackInfo.primaryModel} ${parsedData._fallbackInfo.reason}로 인해 대체 모델(${parsedData._fallbackInfo.usedModel})로 분석했습니다.`
        : '';
      sendTelegramMessage(chatId, '🤔 내용에서 일정이나 할 일을 찾지 못했습니다. 날짜나 내용을 조금 더 구체적으로 적어주세요!' + fbNotice);
      return HtmlService.createHtmlOutput('OK');
    }

    // 만약 이전 대기 건이 남아있다면 버튼 정리
    const priorReg = getPendingRegistration();
    if (priorReg && priorReg._messageId) {
      removeMessageReplyMarkup(chatId, priorReg._messageId);
    }
    clearPendingRegistration();

    // [안전장치] 등록 전 구글 캘린더 기존 일정과의 중복(더블 부킹) 사전 감지 (API 소모 0회)
    const conflicts = checkScheduleConflicts(parsedData.events || [], config);

    // 사용자에게 확인을 요청하는 미리보기 메시지 조립 및 발송 (충돌 경고 및 모델 우회 안내 포함)
    const previewPrompt = buildPreRegistrationPrompt(parsedData.events || [], parsedData.tasks || [], config, false, conflicts, parsedData._fallbackInfo);
    const sentMsgId = sendTelegramMessage(chatId, previewPrompt, getConfirmationInlineKeyboard());

    // 구글에 바로 등록하지 않고 임시 저장(대기 상태 및 30분 자동 만료 타이머 가동)
    setPendingRegistration(parsedData, sentMsgId, chatId, userText);

  } catch (error) {
    console.error('doPost 실행 상세 오류:', error);
    if (config.MY_CHAT_ID) {
      const friendlyMessage = formatUserFriendlyError(error);
      sendTelegramMessage(config.MY_CHAT_ID, friendlyMessage);
    }
  } finally {
    if (hasLock) {
      try {
        lock.releaseLock();
      } catch (lockErr) {
        console.warn('락 해제 중 경고:', lockErr);
      }
    }
  }

  return HtmlService.createHtmlOutput('OK');
}

/**
 * ----------------------------------------------------------------------------
 * [PART 3] Gemini AI 자연어 분석 및 수정 (parseWithGemini / parseImageWithGemini / modifyWithGemini)
 * ----------------------------------------------------------------------------
 */

// 1. 텔레그램 파일 다운로드 헬퍼 (멀티모달 이미지 다운로드)
function downloadTelegramFile(fileId, config) {
  if (!config.TELEGRAM_BOT_TOKEN) {
    throw new Error('TELEGRAM_BOT_TOKEN이 스크립트 속성에 설정되지 않았습니다.');
  }

  const getFileUrl = `https://api.telegram.org/bot${config.TELEGRAM_BOT_TOKEN}/getFile?file_id=${fileId}`;
  const fileRes = UrlFetchApp.fetch(getFileUrl, { muteHttpExceptions: true });

  if (fileRes.getResponseCode() !== 200) {
    throw new Error('텔레그램 파일 정보를 불러오지 못했습니다.');
  }

  const fileData = JSON.parse(fileRes.getContentText());
  const filePath = fileData.result.file_path;

  const downloadUrl = `https://api.telegram.org/file/bot${config.TELEGRAM_BOT_TOKEN}/${filePath}`;
  const imageRes = UrlFetchApp.fetch(downloadUrl, { muteHttpExceptions: true });

  return imageRes.getBlob();
}

// 2. 공통 시스템 프롬프트 생성 헬퍼
function getGeminiSystemPrompt() {
  const now = new Date();
  const timeZone = 'Asia/Seoul';
  const currentDateStr = Utilities.formatDate(now, timeZone, 'yyyy-MM-dd (E) HH:mm:ss');
  const config = getConfig();

  return `
당신은 사용자의 줄글 메시지나 공문서/포스터/게시판 이미지 등을 정밀 분석하여
'구글 캘린더 일정(events)'과 'Google Tasks 할 일(tasks)'로 정확히 분류하고 구조화하는 AI 비서입니다.
현재 시각(한국 시간 KST, Asia/Seoul): ${currentDateStr}

[입력 텍스트/이미지 분석 핵심 원칙]
1. 텍스트/이미지 성격 분석:
   - 텍스트뿐만 아니라 공문서, 주간학습안내, 가정통신문, 행사 포스터 이미지의 시각적 텍스트와 레이아웃을 정확히 판독합니다.
   - 공지 내에 포함된 "행사/주간 기간"은 [일정(events)]으로, "협조 사항/제출/업로드/신청 등 기한 내 완료해야 하는 일"은 [할 일(tasks)]로 분리 추출합니다.
   - 단, "추후 안내", "다시 연락드리겠습니다" 등 아직 구체적 행동이나 마감일이 정해지지 않은 미확정 사항은 별도 Task로 만들지 않고 제외하거나 관련 Task의 notes에 참고로만 포함합니다.

2. 시간 일정 (events) 분류 규칙:
   - 특정 날짜, 시각, 또는 기간이 지정된 행사, 약속, 수업, 회의, 연수 등은 events 배열에 넣습니다.
   - calendarType (반드시 "personal" 또는 "work" 중 하나):
     * "work": 학교, 수업, 강의, 보강, 학사일정, 장학, 교직원 회의, 연수, 세미나, 상담, 시험, 출장, 공문, 연구, 학교 행사 등 업무와 관련된 모든 일정
     * "personal": 개인 약속, 식사, 병원, 운동, 가족 행사, 여행, 취미 등 사적인 일정
   - isAllDay (종일 여부):
     * 구체적인 시간(예: 14시) 없이 날짜 또는 기간(예: 10.26~10.30)으로 안내된 일정은 isAllDay: true 로 지정합니다.
   - startDate / endDate / date:
     * 단일 날짜: startDate, endDate, date 모두 해당 날짜("YYYY-MM-DD")로 작성합니다.
     * 기간형 일정(예: "10. 26.(월) ~ 10. 30.(금)"):
       startDate = "YYYY-10-26", endDate = "YYYY-10-30", date = "YYYY-10-26"
     * 연도가 생략된 경우 현재 시각의 연도를 기준으로 추론합니다.
   - startTime / endTime:
     * isAllDay가 false일 때 반드시 ISO 8601 한국 시간 형식(예: "2026-10-22T14:00:00+09:00")으로 작성합니다.
     * 종료 시각이 따로 언급되지 않았다면 시작 시각으로부터 ${config.DEFAULT_EVENT_DURATION_MIN}분 뒤로 설정합니다.

3. 할 일 및 목표 (tasks) 분류 규칙:
   - 특정 시간 약속이 아니라, 특정 날짜까지 완료·제출·작성해야 하는 '업무', '협조사항', '할 일'은 tasks 배열에 넣습니다.
   - 공지문에 "가. ~ 작성 부탁드립니다", "나. ~ 업로드 부탁드립니다"처럼 여러 협조 사항이 있으면 각각 독립된 개별 Task 객체로 분리합니다.
   - title (제목):
     * [일간], [주간] 등의 말머리 없이, 무엇을 해야 하는지 명확하고 간결한 업무명으로 작성합니다.
     * 예: "동료 장학 공개 수업 날짜 및 교시 스프레드시트 작성", "공개 수업 지도안 파일 쿨박스 업로드"
   - dueDate (마감일, "YYYY-MM-DD"):
     * 본문에 명시된 기한(예: "10월 19일(월)까지" ➔ "YYYY-10-19")을 추출합니다.
     * 기한 언급이 없으면 오늘 날짜, 주 단위 언급이면 7일 뒤로 설정합니다.
   - dueTime (마감 시각, "HH:mm"):
     * 할 일에 구체적인 마감 시각이나 목표 시각(예: "오후 3시까지", "17:00 마감", "10시까지 제출")이 언급된 경우 24시간제 "HH:mm" 형식(예: "15:00", "17:00", "10:00")으로 추출합니다.
     * 구체적인 시각 언급이 없으면 빈 문자열("")로 작성합니다.
   - notes (상세 메모):
     * 본문에 첨부된 웹 링크/URL(예: "https://example.com/schedule"), 제출 장소/수단(예: "쿨박스", "스프레드시트"), 유의사항(예: "수업 장소/날짜/교시 정확히 기재, 3학년 당겨오기 제외, 1시간 선택")을 누락 없이 요약 정리하여 작성합니다.

반드시 아래 JSON 구조로만 응답하세요:
{
  "events": [
    {
      "title": "일정 제목",
      "calendarType": "personal 또는 work",
      "isAllDay": true,
      "startDate": "YYYY-MM-DD",
      "endDate": "YYYY-MM-DD",
      "date": "YYYY-MM-DD",
      "startTime": "YYYY-MM-DDTHH:mm:ss+09:00 (isAllDay가 false일 때만)",
      "endTime": "YYYY-MM-DDTHH:mm:ss+09:00 (isAllDay가 false일 때만)",
      "location": "장소 (없으면 빈 문자열)",
      "description": "상세 내용 또는 메모 (없으면 빈 문자열)"
    }
  ],
  "tasks": [
    {
      "title": "말머리 없는 깔끔한 할 일 제목",
      "dueDate": "YYYY-MM-DD",
      "dueTime": "HH:mm (구체적 마감 시각이 있을 때만, 없으면 빈 문자열)",
      "notes": "URL 링크, 제출처, 유의사항 등 상세 메모 (없으면 빈 문자열)"
    }
  ]
}
`.trim();
}

// 3. 신규 줄글 및 복합 공지문 텍스트 분석
function parseWithGemini(userText, config) {
  if (!config.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY가 스크립트 속성에 설정되지 않았습니다.');
  }

  const systemPrompt = getGeminiSystemPrompt();

  const payload = {
    systemInstruction: {
      parts: [{ text: systemPrompt }]
    },
    contents: [
      {
        role: 'user',
        parts: [{ text: userText }]
      }
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.1
    }
  };

  return callGeminiWithFallback(payload, config);
}

// 4. 멀티모달 이미지 분석 (1회 호출로 이미지 판독 + JSON 추출 동시 수행)
function parseImageWithGemini(imageBlob, optionalCaption, config) {
  if (!config.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY가 스크립트 속성에 설정되지 않았습니다.');
  }

  const systemPrompt = getGeminiSystemPrompt();

  const base64Data = Utilities.base64Encode(imageBlob.getBytes());
  const mimeType = imageBlob.getContentType() || 'image/jpeg';

  const userParts = [
    {
      inlineData: {
        mimeType: mimeType,
        data: base64Data
      }
    },
    {
      text: optionalCaption
        ? `다음 이미지와 사용자의 추가 설명("${optionalCaption}")을 분석하여 구글 캘린더 일정과 Google Tasks 할 일 JSON으로 추출해 주세요.`
        : '첨부된 이미지(공문서, 안내문, 포스터 등)를 판독하여 구글 캘린더 일정과 Google Tasks 할 일 JSON으로 정확히 추출해 주세요.'
    }
  ];

  const payload = {
    systemInstruction: {
      parts: [{ text: systemPrompt }]
    },
    contents: [
      {
        role: 'user',
        parts: userParts
      }
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.1
    }
  };

  return callGeminiWithFallback(payload, config);
}

// 5. 기존 파싱 데이터에 사용자의 자연어 수정 지시를 반영하여 갱신된 JSON 반환
function modifyWithGemini(currentData, userText, config) {
  if (!config.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY가 스크립트 속성에 설정되지 않았습니다.');
  }

  const now = new Date();
  const timeZone = 'Asia/Seoul';
  const currentDateStr = Utilities.formatDate(now, timeZone, 'yyyy-MM-dd (E) HH:mm:ss');

  const cleanDataForPrompt = {
    events: (currentData && currentData.events) ? currentData.events : [],
    tasks: (currentData && currentData.tasks) ? currentData.tasks : []
  };

  const systemPrompt = `
당신은 사용자의 요청에 따라 기존에 추출된 '구글 캘린더 일정(events)'과 'Google Tasks 할 일(tasks)' JSON 데이터를 정밀하게 수정 및 보완하는 AI 비서입니다.
현재 시각(한국 시간 KST, Asia/Seoul): ${currentDateStr}

[기존 데이터 원본]
${JSON.stringify(cleanDataForPrompt, null, 2)}

[수정 및 보완 규칙]
1. 사용자의 요청(예: "회의 시간 3시로 바꿔줘", "개인이 아니라 학교 일정이야", "채점 마감일 금요일로 해줘", "일정 삭제해줘", "장소는 302호야", "운동 일정 추가해줘", "메모에 링크 넣어줘")을 분석하여 기존 데이터의 해당 항목이나 필드만 정확히 수정하세요.
2. 사용자가 특정 항목의 변경만 요청했다면, 언급되지 않은 다른 항목이나 필드는 기존 값을 그대로 보존하세요.
3. 사용자가 새로운 일정이나 할 일을 추가해달라고 하면 기존 배열에 새 항목을 추가하고, 삭제해달라고 하면 배열에서 제외하세요.
4. calendarType은 반드시 "personal" 또는 "work" 중 하나여야 합니다.
5. 기간형 일정의 경우 startDate, endDate, date를 일관되게 유지하세요.
6. Tasks의 title은 [일간], [주간], [HH:mm까지] 등의 말머리 없이 순수 업무명만 유지하고, 마감 시각이 지정/변경된 경우 dueTime("HH:mm", 없으면 "") 필드에 반영하세요.

반드시 아래 JSON 구조로만 응답하세요:
{
  "events": [
    {
      "title": "일정 제목",
      "calendarType": "personal 또는 work",
      "isAllDay": true,
      "startDate": "YYYY-MM-DD",
      "endDate": "YYYY-MM-DD",
      "date": "YYYY-MM-DD",
      "startTime": "YYYY-MM-DDTHH:mm:ss+09:00",
      "endTime": "YYYY-MM-DDTHH:mm:ss+09:00",
      "location": "장소 (없으면 빈 문자열)",
      "description": "상세 내용 또는 메모 (없으면 빈 문자열)"
    }
  ],
  "tasks": [
    {
      "title": "말머리 없는 깔끔한 할 일 제목",
      "dueDate": "YYYY-MM-DD",
      "dueTime": "HH:mm (구체적 마감 시각이 있을 때만, 없으면 빈 문자열)",
      "notes": "URL 링크, 제출처, 유의사항 등 상세 메모 (없으면 빈 문자열)"
    }
  ]
}
`.trim();

  const payload = {
    systemInstruction: {
      parts: [{ text: systemPrompt }]
    },
    contents: [
      {
        role: 'user',
        parts: [{ text: userText }]
      }
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.1
    }
  };

  return callGeminiWithFallback(payload, config);
}

// 6. Gemini 다중 모델 자동 폴백(Fallback) 호출 래퍼
//    - 1순위 모델(gemini-3.8-flash)에서 503(과부하)/429(한도)/404(미지원) 등 발생 시
//      웹훅 타임아웃을 방지하기 위해 즉시 2순위 모델(gemini-3.5-flash-lite)로 자동 우회
function callGeminiWithFallback(payload, config) {
  const rawModels = [config.GEMINI_MODEL].concat(config.GEMINI_FALLBACK_MODELS || []);
  const models = [];
  rawModels.forEach(m => {
    const clean = (m || '').trim();
    if (clean && !models.includes(clean)) {
      models.push(clean);
    }
  });

  let lastError = null;
  let primaryFailReason = '';

  for (let i = 0; i < models.length; i++) {
    const modelName = models[i];
    const isLastModel = (i === models.length - 1);
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${config.GEMINI_API_KEY}`;

    try {
      // 다음 폴백 모델이 남아있으면 1회 즉시 시도 후 실패 시 바로 우회, 마지막 모델은 1회 재시도(총 2회)
      const maxRetries = isLastModel ? 2 : 1;
      const result = callGeminiWithRetry(url, payload, maxRetries);
      if (i > 0) {
        console.log(`[모델 자동 우회 성공] 대체 모델(${modelName})로 정상 처리되었습니다.`);
        if (result && typeof result === 'object') {
          result._fallbackInfo = {
            primaryModel: models[0],
            usedModel: modelName,
            reason: primaryFailReason || '일시 오류'
          };
        }
      }
      return result;
    } catch (err) {
      lastError = err;
      const errMsg = (err && err.message) ? err.message : String(err);

      // API 키 인증/권한 오류(401, 403)는 모델을 바꿔도 동일하므로 즉시 중단
      if (errMsg.includes('HTTP 401') || errMsg.includes('HTTP 403') || errMsg.includes('API_KEY_INVALID')) {
        throw err;
      }

      if (i === 0) {
        if (errMsg.includes('503') || errMsg.includes('high demand') || errMsg.includes('UNAVAILABLE')) {
          primaryFailReason = '서버 과부하(503)';
        } else if (errMsg.includes('429') || errMsg.includes('RESOURCE_EXHAUSTED')) {
          primaryFailReason = '요청 한도 초과(429)';
        } else if (errMsg.includes('404') || errMsg.includes('NOT_FOUND')) {
          primaryFailReason = '모델 미지원(404)';
        } else {
          primaryFailReason = '일시 오류';
        }
      }

      if (!isLastModel) {
        console.warn(`[모델 자동 전환] ${modelName} 호출 실패 ➔ 다음 모델(${models[i + 1]})로 우회합니다. 원인: ${errMsg}`);
        continue;
      }
    }
  }

  throw lastError || new Error('Gemini API 호출에 실패했습니다.');
}

// 7. Gemini 단일 모델 호출 및 재시도 래퍼 (Fail-Fast: 웹훅 타임아웃 방어)
function callGeminiWithRetry(url, payload, maxRetries) {
  const options = {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };

  const retryLimit = (typeof maxRetries === 'number' && maxRetries >= 1) ? maxRetries : 2;
  let response = null;
  let statusCode = 0;
  let responseBody = '';

  for (let attempt = 1; attempt <= retryLimit; attempt++) {
    response = UrlFetchApp.fetch(url, options);
    statusCode = response.getResponseCode();
    responseBody = response.getContentText();

    if (statusCode === 200) {
      break;
    }

    if ((statusCode === 503 || statusCode === 429) && attempt < retryLimit) {
      console.warn(`Gemini API HTTP ${statusCode} 감지. 1초 후 재시도... (${attempt}/${retryLimit})`);
      Utilities.sleep(1000);
      continue;
    }

    throw new Error(`Gemini API 호출 실패 (HTTP ${statusCode}): ${responseBody}`);
  }

  const jsonResult = JSON.parse(responseBody);
  if (!jsonResult.candidates || !jsonResult.candidates[0] || !jsonResult.candidates[0].content) {
    throw new Error(`Gemini 응답에 유효한 결과(candidates)가 없습니다: ${responseBody}`);
  }
  const rawParts = jsonResult.candidates[0].content.parts;
  if (!rawParts || rawParts.length === 0 || !rawParts[0].text) {
    throw new Error(`Gemini 응답 본문이 비어있습니다: ${responseBody}`);
  }

  let rawJsonText = rawParts[0].text.trim();
  if (rawJsonText.startsWith('```json')) {
    rawJsonText = rawJsonText.replace(/^```json\s*/i, '').replace(/\s*```$/i, '').trim();
  } else if (rawJsonText.startsWith('```')) {
    rawJsonText = rawJsonText.replace(/^```\s*/i, '').replace(/\s*```$/i, '').trim();
  }

  return JSON.parse(rawJsonText);
}

/**
 * ----------------------------------------------------------------------------
 * [PART 4] 캘린더 등록 및 중복(충돌) 사전 감지 (registerCalendarEvents / checkScheduleConflicts)
 * ----------------------------------------------------------------------------
 */

/**
 * 서브 캘린더 분리 여부 판별 (WORK_CALENDAR_ID가 존재하고 PERSONAL_CALENDAR_ID와 다를 때만 true)
 */
function hasSeparateWorkCalendar(config) {
  if (!config.WORK_CALENDAR_ID) return false;
  const workId = String(config.WORK_CALENDAR_ID).trim();
  const personalId = String(config.PERSONAL_CALENDAR_ID || 'primary').trim();
  return workId !== '' && workId !== 'primary' && workId !== personalId;
}

// 1. 등록 전 기존 일정과의 시간 중복(더블 부킹) 사전 감지 (Gemini API 소모 0회)
function checkScheduleConflicts(events, config) {
  const conflicts = [];
  if (!events || events.length === 0) return conflicts;

  const timeZone = 'Asia/Seoul';
  const hasWork = hasSeparateWorkCalendar(config);

  events.forEach(item => {
    if (item.isAllDay || !item.startTime || !item.endTime) return;

    const start = new Date(item.startTime);
    const end = new Date(item.endTime);

    const calendarsToCheck = [];
    const personalCal = (config.PERSONAL_CALENDAR_ID === 'primary')
      ? CalendarApp.getDefaultCalendar()
      : CalendarApp.getCalendarById(config.PERSONAL_CALENDAR_ID);
    if (personalCal) calendarsToCheck.push({ cal: personalCal, tag: hasWork ? '개인' : '일정' });

    if (hasWork) {
      const workCal = CalendarApp.getCalendarById(config.WORK_CALENDAR_ID);
      if (workCal) calendarsToCheck.push({ cal: workCal, tag: '학교/업무' });
    }

    calendarsToCheck.forEach(entry => {
      try {
        const existingEvents = entry.cal.getEvents(start, end);
        existingEvents.forEach(ev => {
          if (!ev.isAllDayEvent()) {
            const evStart = Utilities.formatDate(ev.getStartTime(), timeZone, 'HH:mm');
            const evEnd = Utilities.formatDate(ev.getEndTime(), timeZone, 'HH:mm');
            conflicts.push(`⚠️ [${entry.tag}] "${ev.getTitle()}" (${evStart}~${evEnd}) 일정과 시간이 겹칩니다.`);
          }
        });
      } catch (e) {
        console.warn('충돌 검사 중 캘린더 조회 오류:', e);
      }
    });
  });

  return conflicts;
}

// 2. 구글 캘린더 등록 및 실행 취소용 Event ID 반환
function registerCalendarEvents(events, config) {
  const summary = [];
  const registeredEvents = [];

  if (!events || events.length === 0) {
    return { summary, registeredEvents };
  }

  const hasWork = hasSeparateWorkCalendar(config);

  events.forEach(item => {
    let targetCalendar = null;
    let calendarId = '';
    let calendarNameTag = hasWork ? '개인' : '일정';

    if (item.calendarType === 'work' && hasWork) {
      targetCalendar = CalendarApp.getCalendarById(config.WORK_CALENDAR_ID);
      calendarId = config.WORK_CALENDAR_ID;
      calendarNameTag = '학교/업무';
    } else {
      targetCalendar = (config.PERSONAL_CALENDAR_ID === 'primary')
        ? CalendarApp.getDefaultCalendar()
        : CalendarApp.getCalendarById(config.PERSONAL_CALENDAR_ID);
      calendarId = config.PERSONAL_CALENDAR_ID || 'primary';
      calendarNameTag = hasWork ? '개인' : '일정';
    }

    if (!targetCalendar) {
      throw new Error(`[${calendarNameTag}] 캘린더를 찾을 수 없습니다. 스크립트 속성의 캘린더 ID를 확인해주세요.`);
    }

    const eventOptions = {
      description: item.description || '',
      location: item.location || ''
    };

    let createdEvent = null;

    if (item.isAllDay) {
      const isMultiDay = item.endDate && item.startDate && (item.startDate !== item.endDate);

      if (isMultiDay) {
        const startParts = item.startDate.split('-');
        const endParts = item.endDate.split('-');
        const startDateObj = new Date(Number(startParts[0]), Number(startParts[1]) - 1, Number(startParts[2]));
        const exclusiveEndDateObj = new Date(Number(endParts[0]), Number(endParts[1]) - 1, Number(endParts[2]) + 1);

        createdEvent = targetCalendar.createAllDayEvent(item.title, startDateObj, exclusiveEndDateObj, eventOptions);
        summary.push(`📅 [${calendarNameTag}] ${item.title} (${item.startDate} ~ ${item.endDate}, 종일)`);
      } else {
        const targetDateStr = item.startDate || item.date;
        const targetDate = new Date(`${targetDateStr}T00:00:00+09:00`);
        createdEvent = targetCalendar.createAllDayEvent(item.title, targetDate, eventOptions);
        summary.push(`📅 [${calendarNameTag}] ${item.title} (${targetDateStr}, 종일)`);
      }
    } else {
      const startTime = new Date(item.startTime);
      const endTime = new Date(item.endTime);
      createdEvent = targetCalendar.createEvent(item.title, startTime, endTime, eventOptions);

      const formattedTime = `${Utilities.formatDate(startTime, 'Asia/Seoul', 'MM/dd HH:mm')}~${Utilities.formatDate(endTime, 'Asia/Seoul', 'HH:mm')}`;
      summary.push(`📅 [${calendarNameTag}] ${item.title} (${formattedTime})`);
    }

    if (createdEvent) {
      registeredEvents.push({
        calendarId: calendarId,
        eventId: createdEvent.getId(),
        title: item.title
      });
    }
  });

  return { summary, registeredEvents };
}

/**
 * ----------------------------------------------------------------------------
 * [PART 5] Google Tasks 등록 및 텔레그램 완료 처리 (registerGoogleTasks / completeGoogleTask)
 * ----------------------------------------------------------------------------
 */

/**
 * 할 일(Task) 제목에 마감 시각([HH:mm까지])을 깔끔하게 결합하는 헬퍼
 * (Google Tasks API가 마감 시각 저장을 지원하지 않으므로 제목 말머리로 시각 보존)
 */
function formatTaskTitleWithTime(rawTitle, dueTime) {
  let cleanTitle = (rawTitle || '새 할 일')
    .replace(/^\[(일간|주간)\]\s*/, '')
    .replace(/^\[\d{1,2}:\d{2}(?:까지| 마감)?\]\s*/, '')
    .trim();

  const validTime = (dueTime && /^([01]\d|2[0-3]):([0-5]\d)$/.test(String(dueTime).trim()))
    ? String(dueTime).trim()
    : '';

  if (validTime && !cleanTitle.includes(validTime)) {
    return `[${validTime}까지] ${cleanTitle}`;
  }
  return cleanTitle;
}

// 1. Google Tasks 등록 및 실행 취소용 Task ID 반환
function registerGoogleTasks(tasks) {
  const summary = [];
  const registeredTasks = [];

  if (!tasks || tasks.length === 0) {
    return { summary, registeredTasks };
  }

  tasks.forEach(item => {
    try {
      const finalTitle = formatTaskTitleWithTime(item.title, item.dueTime);
      const newTask = {
        title: finalTitle,
        notes: item.notes || ''
      };

      // dueDate 유효성 정규식 검증 (YYYY-MM-DD 형식일 때만 RFC 3339 due 필드 지정)
      let formattedDue = '';
      if (item.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(String(item.dueDate).trim())) {
        formattedDue = String(item.dueDate).trim();
        newTask.due = `${formattedDue}T00:00:00.000Z`;
      }

      const created = Tasks.Tasks.insert(newTask, '@default');

      const dueTimeStr = (item.dueTime && /^([01]\d|2[0-3]):([0-5]\d)$/.test(String(item.dueTime).trim()))
        ? ` ${String(item.dueTime).trim()}`
        : '';
      const dueInfo = formattedDue ? ` (마감: ${formattedDue}${dueTimeStr})` : '';
      let taskLine = `✅ ${finalTitle}${dueInfo}`;
      if (item.notes) {
        taskLine += `\n   📝 메모: ${item.notes}`;
      }
      summary.push(taskLine);

      if (created && created.id) {
        registeredTasks.push({
          taskId: created.id,
          title: finalTitle
        });
      }
    } catch (taskErr) {
      console.error(`Google Tasks 개별 항목 등록 실패 ("${item.title}"):`, taskErr);
      summary.push(`⚠️ [등록 실패] ${item.title || '할 일'} (원인: ${taskErr.message})`);
    }
  });

  return { summary, registeredTasks };
}

/**
 * Google Tasks 미완료 목록을 마감일 오름차순(가장 이른 마감일 우선)으로 정렬
 * 1. 마감일이 있는 항목 오름차순 (과거 기한 지남 ➔ 오늘 ➔ 미래 순)
 * 2. 마감일이 없는 항목은 맨 뒤로 배치
 * 3. 마감일이 동일한 경우 제목 가나다순 정렬
 */
function sortTasksByDueDate(tasks) {
  if (!tasks || !Array.isArray(tasks)) return [];
  return [...tasks].sort((a, b) => {
    const dueA = a.due ? a.due.substring(0, 10) : '';
    const dueB = b.due ? b.due.substring(0, 10) : '';

    if (dueA && dueB) {
      if (dueA !== dueB) {
        return dueA.localeCompare(dueB);
      }
      return (a.title || '').localeCompare(b.title || '');
    }

    if (dueA && !dueB) return -1;
    if (!dueA && dueB) return 1;

    return (a.title || '').localeCompare(b.title || '');
  });
}

// 2. 현재 미완료 할 일 목록 조회 (마감일 오름차순 정렬 및 번호 매김)
function getActiveTasksListMessage() {
  const taskList = Tasks.Tasks.list('@default', { showCompleted: false });
  const rawTasks = taskList.items || [];

  if (rawTasks.length === 0) {
    return '🎉 현재 등록된 미완료 할 일이 없습니다!';
  }

  const allTasks = sortTasksByDueDate(rawTasks);
  const timeZone = 'Asia/Seoul';
  const todayYmd = Utilities.formatDate(new Date(), timeZone, 'yyyy-MM-dd');

  const lines = ['📋 【현재 미완료 할 일 목록 (마감일순)】', ''];
  allTasks.forEach((t, idx) => {
    const dueStr = t.due ? t.due.substring(0, 10) : '';
    let dueTag = '기한 없음';
    if (dueStr) {
      if (dueStr < todayYmd) {
        dueTag = `기한: ${dueStr} ⚠️기한지남`;
      } else if (dueStr === todayYmd) {
        dueTag = `기한: ${dueStr} 🔥오늘마감`;
      } else {
        dueTag = `기한: ${dueStr}`;
      }
    }
    lines.push(`${idx + 1}. ${t.title} (${dueTag})`);
  });

  lines.push('');
  lines.push('💡 완료하시려면 /완료 [번호] 를 입력해 주세요. (예: /완료 1)');

  return lines.join('\n');
}

// 3. 번호(인덱스) 또는 제목으로 할 일 완료 처리 (마감일순 정렬 인덱스와 1:1 동기화)
function completeGoogleTaskByQuery(query) {
  const taskList = Tasks.Tasks.list('@default', { showCompleted: false });
  const rawTasks = taskList.items || [];

  if (rawTasks.length === 0) {
    return 'ℹ️ 현재 완료할 미완료 할 일이 없습니다.';
  }

  const allTasks = sortTasksByDueDate(rawTasks);

  let targetTask = null;
  const numIndex = parseInt(query, 10);

  if (!isNaN(numIndex) && numIndex >= 1 && numIndex <= allTasks.length) {
    targetTask = allTasks[numIndex - 1];
  } else {
    targetTask = allTasks.find(t => t.title.toLowerCase().includes(query.toLowerCase()));
  }

  if (!targetTask) {
    return `🤔 일치하는 할 일을 찾지 못했습니다: "${query}"\n(/할일 명령어로 목록과 번호를 확인해 보세요.)`;
  }

  targetTask.status = 'completed';
  Tasks.Tasks.update(targetTask, '@default', targetTask.id);

  return `🎉 할 일을 완료 처리했습니다!\n\n• 완료된 할 일: "${targetTask.title}"`;
}

/**
 * ----------------------------------------------------------------------------
 * [PART 6] 실행 취소(Undo) 및 미리보기/확인 메시지 빌더
 * ----------------------------------------------------------------------------
 */

// 1. 등록된 각 건의 고유 ID 및 생성 항목 임시 보관 (최근 5건 보관, 5분 유효)
function saveRegistrationRecord(events, tasks, chatId, messageId) {
  const regId = 'reg_' + Date.now();
  const props = PropertiesService.getScriptProperties();
  const rawStore = props.getProperty('REGISTERED_RECORDS');
  let store = {};

  if (rawStore) {
    try {
      store = JSON.parse(rawStore);
    } catch (e) {
      store = {};
    }
  }

  // 10분 이상 지난 만료 레코드 정리
  const now = Date.now();
  for (const key in store) {
    if (now - (store[key].timestamp || 0) > 10 * 60 * 1000) {
      delete store[key];
    }
  }

  store[regId] = {
    events: events || [],
    tasks: tasks || [],
    timestamp: now,
    chatId: chatId ? String(chatId) : null,
    messageId: messageId || null
  };

  props.setProperty('REGISTERED_RECORDS', JSON.stringify(store));
  return regId;
}

// 1-1. 알림 메시지 발송 후 발송된 말풍선의 messageId를 해당 등록 건에 매핑
function updateRegistrationRecordMessage(regId, chatId, messageId) {
  if (!regId || !messageId) return;
  const props = PropertiesService.getScriptProperties();
  const rawStore = props.getProperty('REGISTERED_RECORDS');
  if (!rawStore) return;

  try {
    const store = JSON.parse(rawStore);
    if (store[regId]) {
      if (chatId) store[regId].chatId = String(chatId);
      store[regId].messageId = messageId;
      props.setProperty('REGISTERED_RECORDS', JSON.stringify(store));
    }
  } catch (e) {
    console.warn('updateRegistrationRecordMessage 오류:', e);
  }
}

// 2. 특정 등록 건 실행 취소 (해당 알림 메시지의 되돌리기 버튼 클릭 시 동작)
function undoSpecificRegistration(regId, config) {
  const props = PropertiesService.getScriptProperties();
  const rawStore = props.getProperty('REGISTERED_RECORDS');
  if (!rawStore) {
    return 'ℹ️ 되돌릴 등록 내역이 없거나 이미 취소되었습니다.';
  }

  let store = {};
  try {
    store = JSON.parse(rawStore);
  } catch (e) {
    return '⚠️ 되돌리기 데이터를 읽지 못했습니다.';
  }

  // regId가 전달된 경우 해당 건 조회, 없으면 가장 최근 건 조회
  let targetRecord = null;
  let targetKey = regId;

  if (regId && store[regId]) {
    targetRecord = store[regId];
  } else if (!regId) {
    // 가장 최근 레코드 찾기
    const keys = Object.keys(store);
    if (keys.length > 0) {
      keys.sort((a, b) => (store[b].timestamp || 0) - (store[a].timestamp || 0));
      targetKey = keys[0];
      targetRecord = store[targetKey];
    }
  }

  if (!targetRecord) {
    return 'ℹ️ 해당 등록 건의 되돌리기 유효시간이 만료되었거나 이미 취소된 작업입니다.';
  }

  const elapsedMin = (Date.now() - (targetRecord.timestamp || 0)) / (60 * 1000);
  if (elapsedMin > (config.UNDO_TIMEOUT_MIN || 5)) {
    if (targetRecord.chatId && targetRecord.messageId) {
      removeMessageReplyMarkup(targetRecord.chatId, targetRecord.messageId);
    }
    delete store[targetKey];
    props.setProperty('REGISTERED_RECORDS', JSON.stringify(store));
    scheduleUndoTimeoutTrigger(config.UNDO_TIMEOUT_MIN || 5);
    return `⌛ 해당 등록 건의 유효시간(${config.UNDO_TIMEOUT_MIN || 5}분)이 경과하여 되돌릴 수 없습니다.`;
  }

  const deletedSummary = [];

  // 캘린더 이벤트 삭제
  if (targetRecord.events && targetRecord.events.length > 0) {
    targetRecord.events.forEach(item => {
      try {
        const cal = (item.calendarId === 'primary' || !item.calendarId)
          ? CalendarApp.getDefaultCalendar()
          : CalendarApp.getCalendarById(item.calendarId);
        if (cal) {
          const ev = cal.getEventById(item.eventId);
          if (ev) {
            ev.deleteEvent();
            deletedSummary.push(`📅 [일정 삭제] ${item.title}`);
          }
        }
      } catch (err) {
        console.warn('이벤트 삭제 실패:', err);
      }
    });
  }

  // Tasks 삭제
  if (targetRecord.tasks && targetRecord.tasks.length > 0) {
    targetRecord.tasks.forEach(item => {
      try {
        Tasks.Tasks.remove('@default', item.taskId);
        deletedSummary.push(`✅ [할 일 삭제] ${item.title}`);
      } catch (err) {
        console.warn('Tasks 삭제 실패:', err);
      }
    });
  }

  // 해당 말풍선에서 [되돌리기] 버튼 제거
  if (targetRecord.chatId && targetRecord.messageId) {
    removeMessageReplyMarkup(targetRecord.chatId, targetRecord.messageId);
  }

  // 처리된 레코드 삭제 후 저장
  delete store[targetKey];
  props.setProperty('REGISTERED_RECORDS', JSON.stringify(store));

  // 남아있는 다른 등록 건의 만료 트리거 재계산 (연쇄 스케줄링)
  scheduleUndoTimeoutTrigger(config.UNDO_TIMEOUT_MIN || 5);

  if (deletedSummary.length === 0) {
    return 'ℹ️ 해당 건에서 삭제할 대상을 찾지 못했거나 이미 삭제되었습니다.';
  }

  return [
    '↩️ 【해당 등록 건 실행 취소 완료】',
    '해당 알림 메시지로 등록되었던 항목들을 구글 캘린더와 Tasks에서 정상적으로 삭제했습니다.',
    '',
    ...deletedSummary
  ].join('\n');
}

// 2-1. [되돌리기 타이머 예약] 남은 등록 건 중 가장 빠른 만료 시각으로 구글 정밀 트리거 설정 (다중 등록 연쇄 계산)
function scheduleUndoTimeoutTrigger(timeoutMinutes) {
  cancelUndoTimeoutTrigger();

  const props = PropertiesService.getScriptProperties();
  const rawStore = props.getProperty('REGISTERED_RECORDS');
  if (!rawStore) return;

  let store = {};
  try {
    store = JSON.parse(rawStore);
  } catch (e) {
    return;
  }

  const keys = Object.keys(store);
  if (keys.length === 0) return;

  const timeoutMs = (timeoutMinutes || 5) * 60 * 1000;
  const now = Date.now();
  let earliestExpireAt = Infinity;

  keys.forEach(k => {
    const rec = store[k];
    const exp = (rec.timestamp || now) + timeoutMs;
    if (exp < earliestExpireAt) {
      earliestExpireAt = exp;
    }
  });

  if (earliestExpireAt !== Infinity) {
    // 이미 만료 시각이 지난 경우 최소 2초 뒤 바로 실행되도록 보정
    const runAtMs = Math.max(earliestExpireAt, now + 2000);
    ScriptApp.newTrigger('handleUndoTimeoutAlarm')
      .timeBased()
      .at(new Date(runAtMs))
      .create();
  }
}

// 2-2. [되돌리기 타이머 해제]
function cancelUndoTimeoutTrigger() {
  const triggers = ScriptApp.getProjectTriggers();
  for (let i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'handleUndoTimeoutAlarm') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
}

// 2-3. [되돌리기 만료 알람] 5분 도래 시 구글 서버에서 자동 실행되어 [되돌리기] 버튼 제거 및 다음 건 연쇄 계산
function handleUndoTimeoutAlarm() {
  try {
    cancelUndoTimeoutTrigger();

    const config = getConfig();
    const timeoutMinutes = config.UNDO_TIMEOUT_MIN || 5;
    const timeoutMs = timeoutMinutes * 60 * 1000;
    const now = Date.now();

    const props = PropertiesService.getScriptProperties();
    const rawStore = props.getProperty('REGISTERED_RECORDS');
    if (!rawStore) return;

    let store = {};
    try {
      store = JSON.parse(rawStore);
    } catch (e) {
      return;
    }

    let hasChanges = false;
    let minNextRemainingMs = Infinity;

    for (const regId in store) {
      const rec = store[regId];
      const elapsedMs = now - (rec.timestamp || 0);

      if (elapsedMs >= timeoutMs) {
        // 5분 경과: 텔레그램 메시지에서 [되돌리기] 버튼 제거
        if (rec.chatId && rec.messageId) {
          try {
            removeMessageReplyMarkup(rec.chatId, rec.messageId);
          } catch (err) {
            console.warn(`[되돌리기 만료] 버튼 제거 실패 (msgId: ${rec.messageId}):`, err);
          }
        }
        delete store[regId];
        hasChanges = true;
      } else {
        // 아직 만료되지 않은 다른 등록 건: 남은 시간 연쇄 계산
        const remainingMs = timeoutMs - elapsedMs;
        if (remainingMs < minNextRemainingMs) {
          minNextRemainingMs = remainingMs;
        }
      }
    }

    if (hasChanges) {
      props.setProperty('REGISTERED_RECORDS', JSON.stringify(store));
    }

    // 아직 유효한 다음 등록 건이 남아있는 경우 다음 만료 시각으로 연쇄 트리거 예약!
    if (minNextRemainingMs !== Infinity && Object.keys(store).length > 0) {
      const nextRunAt = new Date(now + Math.max(minNextRemainingMs, 2000));
      ScriptApp.newTrigger('handleUndoTimeoutAlarm')
        .timeBased()
        .at(nextRunAt)
        .create();
    }
  } catch (e) {
    console.error('handleUndoTimeoutAlarm 실행 오류:', e);
  }
}

// 3. 등록 전 사전 확인 미리보기 메시지 (충돌 경고 및 AI 모델 우회 안내 포함)
function buildPreRegistrationPrompt(events, tasks, config, isModified, conflicts, fallbackInfo) {
  const header = isModified
    ? '✏️ 【수정된 일정 및 할 일 등록 확인】\n'
    : '📋 【일정 및 할 일 등록 확인】\n';

  const lines = [header];

  // 1순위 AI 모델 실패로 대체 모델로 우회 처리된 경우 상단에 안내 표시
  if (fallbackInfo && fallbackInfo.usedModel) {
    lines.push(`🔄 [AI 모델 자동 우회] ${fallbackInfo.primaryModel} ${fallbackInfo.reason || '일시 오류'}로 인해 대체 모델(${fallbackInfo.usedModel})로 분석했습니다.`);
    lines.push('');
  }

  // 시간 중복(충돌) 경고가 있으면 상단에 명시
  if (conflicts && conflicts.length > 0) {
    lines.push('⚠️ 【일정 시간 중복(더블 부킹) 경고】');
    conflicts.forEach(c => lines.push(`• ${c}`));
    lines.push('');
  }

  if (events.length > 0) {
    lines.push('【구글 캘린더 일정】');
    events.forEach(item => {
      const tag = (item.calendarType === 'work') ? '학교/업무' : '개인';
      if (item.isAllDay) {
        const isMultiDay = item.endDate && item.startDate && (item.startDate !== item.endDate);
        const dateRangeStr = isMultiDay ? `${item.startDate} ~ ${item.endDate}` : (item.startDate || item.date);
        lines.push(`📅 [${tag}] ${item.title} (${dateRangeStr}, 종일)`);
      } else {
        const start = new Date(item.startTime);
        const end = new Date(item.endTime);
        const timeStr = `${Utilities.formatDate(start, 'Asia/Seoul', 'MM/dd HH:mm')}~${Utilities.formatDate(end, 'Asia/Seoul', 'HH:mm')}`;
        lines.push(`📅 [${tag}] ${item.title} (${timeStr})`);
      }
      if (item.location) lines.push(`   📍 장소: ${item.location}`);
      if (item.description) lines.push(`   📝 내용: ${item.description}`);
    });
    lines.push('');
  }

  if (tasks.length > 0) {
    lines.push('【Google Tasks 할 일】');
    tasks.forEach(item => {
      const displayTitle = formatTaskTitleWithTime(item.title, item.dueTime);
      const dueTimeStr = (item.dueTime && /^([01]\d|2[0-3]):([0-5]\d)$/.test(String(item.dueTime).trim()))
        ? ` ${String(item.dueTime).trim()}`
        : '';
      lines.push(`✅ ${displayTitle} (마감: ${item.dueDate}${dueTimeStr})`);
      if (item.notes) lines.push(`   📝 메모: ${item.notes}`);
    });
    lines.push('');
  }

  lines.push('위 내용으로 캘린더와 Tasks에 등록할까요?');
  lines.push(`👉 아래 [확인] / [취소] 버튼을 누르거나, 채팅으로 "확인" 또는 "취소"를 입력해 주세요. (${config.PENDING_TIMEOUT_MIN || 30}분간 유효)`);
  lines.push('💡 수정할 내용이 있다면 바로 말씀해 주세요. (예: "회의 시간 3시로 변경", "마감일 금요일로 연장")');

  return lines.join('\n').trim();
}

// 4. 최종 등록 완료 알림 메시지
function buildConfirmationMessage(eventResults, taskResults) {
  let messageLines = [
    '✨ 구글 캘린더 및 Tasks에 등록이 완료되었습니다!',
    '💡 혹시 잘못 등록되었다면 5분 이내에 아래 [되돌리기] 버튼을 눌러 해당 건을 즉시 취소할 수 있습니다.\n'
  ];

  if (eventResults.length > 0) {
    messageLines.push('【구글 캘린더 일정】');
    messageLines = messageLines.concat(eventResults);
    messageLines.push('');
  }

  if (taskResults.length > 0) {
    messageLines.push('【Google Tasks 할 일】');
    messageLines = messageLines.concat(taskResults);
  }

  return messageLines.join('\n').trim();
}

function sendTelegramMessage(chatId, text, replyMarkup) {
  const config = getConfig();
  if (!config.TELEGRAM_BOT_TOKEN) {
    throw new Error('TELEGRAM_BOT_TOKEN이 스크립트 속성에 설정되지 않았습니다.');
  }

  // 텔레그램 메시지 길이 제한(최대 4096자) 방어 자동 분할 전송
  const MAX_CHUNK_SIZE = 4000;
  if (text && text.length > MAX_CHUNK_SIZE) {
    const chunks = [];
    let currentChunk = '';
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if ((currentChunk + '\n' + line).length > MAX_CHUNK_SIZE) {
        if (currentChunk) chunks.push(currentChunk);
        currentChunk = line;
      } else {
        currentChunk = currentChunk ? (currentChunk + '\n' + line) : line;
      }
    }
    if (currentChunk) chunks.push(currentChunk);

    let lastMsgId = null;
    for (let c = 0; c < chunks.length; c++) {
      // 마지막 분할 메시지에만 인라인 버튼(replyMarkup) 부착
      const isLast = (c === chunks.length - 1);
      lastMsgId = sendTelegramRawMessage(chatId, chunks[c], isLast ? replyMarkup : null, config);
    }
    return lastMsgId;
  }

  return sendTelegramRawMessage(chatId, text, replyMarkup, config);
}

function sendTelegramRawMessage(chatId, text, replyMarkup, config) {
  const url = `https://api.telegram.org/bot${config.TELEGRAM_BOT_TOKEN}/sendMessage`;
  const payload = {
    chat_id: String(chatId),
    text: text
  };

  if (replyMarkup) {
    payload.reply_markup = replyMarkup;
  }

  const options = {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };

  const res = UrlFetchApp.fetch(url, options);
  try {
    const json = JSON.parse(res.getContentText());
    if (json && json.ok && json.result && json.result.message_id) {
      return json.result.message_id;
    }
  } catch (e) {
    // ignore
  }
  return null;
}

// 말풍선 바로 아래에 붙는 인라인 키보드 [확인] [취소] (텍스트 전용)
function getConfirmationInlineKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: '확인', callback_data: 'CONFIRM' },
        { text: '취소', callback_data: 'CANCEL' }
      ]
    ]
  };
}

// 등록 직후 해당 알림 말풍선 바로 아래에 붙는 전용 되돌리기 인라인 키보드 (텍스트 전용)
function getUndoInlineKeyboard(regId) {
  const callbackData = regId ? `UNDO:${regId}` : 'UNDO';
  return {
    inline_keyboard: [
      [
        { text: '되돌리기', callback_data: callbackData }
      ]
    ]
  };
}

// 텔레그램 인라인 버튼 클릭 응답 (버튼 터치 피드백)
function answerCallbackQuery(callbackQueryId, text) {
  const config = getConfig();
  if (!config.TELEGRAM_BOT_TOKEN || !callbackQueryId) return;

  const url = `https://api.telegram.org/bot${config.TELEGRAM_BOT_TOKEN}/answerCallbackQuery`;
  const payload = {
    callback_query_id: String(callbackQueryId),
    text: text || ''
  };

  UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
}

// 인라인 버튼 클릭 또는 유효시간 만료 후 메시지에서 버튼 제거하여 중복 클릭 방지
function removeMessageReplyMarkup(chatId, messageId) {
  const config = getConfig();
  if (!config.TELEGRAM_BOT_TOKEN || !chatId || !messageId) return;

  const url = `https://api.telegram.org/bot${config.TELEGRAM_BOT_TOKEN}/editMessageReplyMarkup`;
  const payload = {
    chat_id: String(chatId),
    message_id: messageId,
    reply_markup: {
      inline_keyboard: []
    }
  };

  try {
    UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });
  } catch (err) {
    console.warn(`removeMessageReplyMarkup 호출 실패 (msgId: ${messageId}):`, err);
  }
}

/**
 * Gemini API 및 시스템 오류를 사용자가 이해하기 쉬운 한국어 안내로 정돈하는 함수
 */
function formatUserFriendlyError(error) {
  const errMsg = (error && error.message) ? error.message : String(error);

  // 1. HTTP 503 (서버 일시 과부하 / Unavailable)
  if (errMsg.includes('503') || errMsg.includes('high demand') || errMsg.includes('UNAVAILABLE')) {
    return [
      '🚦 【AI 서버 일시 과부하 안내】',
      '',
      '현재 구글 AI(Gemini) 서버에 순간적인 사용량 폭주가 발생하여 분석을 완료하지 못했습니다.',
      '보통 수 초~수십 초 내에 정상화되니, 약 10~20초 뒤에 다시 한 번 메시지를 보내주세요.'
    ].join('\n');
  }

  // 2. HTTP 429 (요청 횟수 / 일일 할당량 초과)
  if (errMsg.includes('429') || errMsg.includes('RESOURCE_EXHAUSTED')) {
    let retryTimeStr = '';
    const retryMatch = errMsg.match(/retry in\s+([0-9a-zA-Z.]+)/i);
    const delayMatch = errMsg.match(/retryDelay"?\s*:\s*"?(\d+)s?/i);

    if (retryMatch) {
      const raw = retryMatch[1];
      const hMatch = raw.match(/(\d+)h/);
      const mMatch = raw.match(/(\d+)m/);
      const sMatch = raw.match(/(\d+)(?:\.\d+)?s/);
      const parts = [];
      if (hMatch) parts.push(`${hMatch[1]}시간`);
      if (mMatch) parts.push(`${mMatch[1]}분`);
      if (sMatch && !hMatch) parts.push(`${sMatch[1]}초`);
      retryTimeStr = parts.join(' ');
    } else if (delayMatch) {
      const totalSec = parseInt(delayMatch[1], 10);
      const hours = Math.floor(totalSec / 3600);
      const mins = Math.floor((totalSec % 3600) / 60);
      retryTimeStr = hours > 0 ? `${hours}시간 ${mins}분` : `${mins}분`;
    }

    const isDailyQuota = errMsg.includes('PerDay') || errMsg.includes('free_tier_requests') || errMsg.includes('limit: 20');

    if (isDailyQuota) {
      const waitNotice = retryTimeStr
        ? `• 할당량 초기화 예정: 약 ${retryTimeStr} 뒤`
        : '• 초기화 시점: 구글 서버 기준 다음 초기화 주기(자정)';

      return [
        '🛑 【AI 일일 무료 할당량 소진 안내】',
        '',
        '현재 사용 중인 Gemini 모델의 하루 무료 호출 한도(20회)를 모두 소진했습니다.',
        waitNotice,
        '',
        '💡 할당량이 초기화된 후 다시 이용해 주시거나, 필요 시 Google AI Studio에서 결제 계정을 등록하시면 한도 제한 없이 이용하실 수 있습니다.'
      ].join('\n');
    }

    return [
      '⏳ 【단시간 요청 한도 초과 안내】',
      '',
      '짧은 시간 동안 연속으로 요청이 접수되어 분당 처리 한도에 도달했습니다.',
      retryTimeStr ? `약 ${retryTimeStr} 뒤에 다시 시도해 주세요.` : '약 1분 정도 여유를 두신 후 다시 시도해 주세요.'
    ].join('\n');
  }

  // 3. HTTP 401, 403 (API 키 유효성/권한 문제)
  if (errMsg.includes('401') || errMsg.includes('403') || errMsg.includes('API_KEY_INVALID')) {
    return [
      '🔑 【AI API 키 인증 오류】',
      '',
      '구글 AI API 키 인증에 실패했습니다.',
      'Google Apps Script의 [스크립트 속성]에 GEMINI_API_KEY가 올바르게 입력되어 있는지 확인해 주세요.'
    ].join('\n');
  }

  // 4. HTTP 404 (지정된 모델 미지원)
  if (errMsg.includes('404') || errMsg.includes('NOT_FOUND')) {
    return [
      '🔍 【AI 모델 설정 오류】',
      '',
      '지정된 Gemini AI 모델을 찾을 수 없습니다.',
      '스크립트의 GEMINI_MODEL 설정을 확인해 주세요.'
    ].join('\n');
  }

  return [
    '⚠️ 【일정/할 일 처리 중 일시 오류 안내】',
    '',
    '메시지를 분석하는 도중 일시적인 오류가 발생했습니다.',
    '잠시 후 다시 시도해 주시거나, 문장을 조금 더 간단하게 나누어 적어주세요.'
  ].join('\n');
}

/**
 * ----------------------------------------------------------------------------
 * [PART 7] 오늘·내일·주간 브리핑 발송 및 요일별 다중 시각 연쇄 자동 예약 시스템 (KST +09:00 엄격 동기화)
 * ----------------------------------------------------------------------------
 */

// 요일 상수 정의
const KOR_DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];
const KOR_DAY_ORDER = ['월', '화', '수', '목', '금', '토', '일'];

/**
 * YYYY-MM-DD 날짜 문자열로부터 서버 타임존 영향 없이 일치하는 한국어 요일('월'~'일') 반환
 * (정오 12:00 UTC 기준 계산하여 전 세계 어느 서버 환경에서도 정확한 요일 도출)
 * @param {string} ymdStr 'YYYY-MM-DD'
 * @returns {string} '일', '월', '화', '수', '목', '금', '토'
 */
function getKoreanDayNameFromYmd(ymdStr) {
  if (!ymdStr) return '';
  const d = new Date(`${ymdStr}T12:00:00Z`);
  return KOR_DAY_NAMES[d.getUTCDay()] || '';
}

/**
 * 사용자 입력 문자열에서 요일 목록을 추출하여 정규화
 * 지원 형식: '월,화', '월화', '월요일,화요일', '월요일 화요일', '평일', '주말', '매일' 등
 * @param {string} rawInput
 * @returns {string[]|null} 유효한 요일 배열 또는 null (미입력 시)
 */
function parseDaysInput(rawInput) {
  if (!rawInput || !rawInput.trim()) return null;
  const text = rawInput.trim();

  if (['매일', '전체', 'all', 'everyday'].includes(text)) {
    return [...KOR_DAY_NAMES];
  }
  if (['평일', '주중'].includes(text)) {
    return ['월', '화', '수', '목', '금'];
  }
  if (['주말'].includes(text)) {
    return ['토', '일'];
  }

  // 텍스트에서 '일, 월, 화, 수, 목, 금, 토' 글자 추출
  const matches = text.match(/[일월화수목금토]/g);
  if (!matches || matches.length === 0) return [];

  const daySet = new Set(matches);
  return sortDays(Array.from(daySet));
}

/**
 * 요일 배열을 월~일 순서로 정렬
 */
function sortDays(daysArray) {
  return [...daysArray].sort((a, b) => {
    return KOR_DAY_ORDER.indexOf(a) - KOR_DAY_ORDER.indexOf(b);
  });
}

/**
 * 요일 배열을 사용자 친화적 문자열로 변환 (7개 전체는 '매일', 평일, 주말 축약)
 */
function formatDays(daysArray) {
  if (!daysArray || daysArray.length === 0) return '없음';
  if (daysArray.length === 7) return '매일';
  const sorted = sortDays(daysArray);
  const joined = sorted.join(',');
  if (joined === '월,화,수,목,금') return '평일(월~금)';
  if (joined === '토,일') return '주말(토,일)';
  return sorted.join(', ');
}

/**
 * 스케줄 목록을 번호순 텍스트 배열로 변환
 */
function formatScheduleList(schedules) {
  if (!schedules || schedules.length === 0) return [];
  return schedules.map((s, idx) => {
    return `  ${idx + 1}. ${s.time} (${formatDays(s.days)})`;
  });
}

// ============================================================================
// 1. 브리핑 본문 발송 함수 (오늘 / 내일 / 주간)
// ============================================================================

// 1-1. [오늘 브리핑] 당일 일정 및 7일 마감 업무 브리핑
function sendMorningBriefing() {
  const config = getConfig();
  const timeZone = 'Asia/Seoul';

  const now = new Date();
  const todayYmd = Utilities.formatDate(now, timeZone, 'yyyy-MM-dd');
  const startOfDay = new Date(`${todayYmd}T00:00:00+09:00`);
  const endOfDay = new Date(`${todayYmd}T23:59:59.999+09:00`);

  const todayDayName = getKoreanDayNameFromYmd(todayYmd);
  const todayTitleStr = `${todayYmd} (${todayDayName})`;

  const next7DaysDate = new Date(startOfDay.getTime() + 7 * 24 * 60 * 60 * 1000);
  const next7DaysYmd = Utilities.formatDate(next7DaysDate, timeZone, 'yyyy-MM-dd');

  const lines = [`☀️ [${todayTitleStr}] 오늘의 일정 및 할 일 브리핑입니다!\n`];

  // 개인 캘린더 일정
  const hasWork = hasSeparateWorkCalendar(config);

  // 캘린더 일정 조회 (단일 모드: 통합 1회 조회 / 듀얼 모드: 개인 및 학교 분리 조회)
  const personalCal = (config.PERSONAL_CALENDAR_ID === 'primary')
    ? CalendarApp.getDefaultCalendar()
    : CalendarApp.getCalendarById(config.PERSONAL_CALENDAR_ID);

  if (!hasWork) {
    // [단일 캘린더 모드]: 서브 캘린더가 없거나 primary와 같으면 중복 없이 단일 섹션으로 출력
    lines.push('📅 【오늘의 일정】');
    if (personalCal) {
      const pEvents = personalCal.getEvents(startOfDay, endOfDay);
      if (pEvents.length === 0) {
        lines.push('• 예정된 일정이 없습니다.');
      } else {
        pEvents.forEach(ev => {
          const timeStr = ev.isAllDayEvent()
            ? '종일'
            : `${Utilities.formatDate(ev.getStartTime(), timeZone, 'HH:mm')}~${Utilities.formatDate(ev.getEndTime(), timeZone, 'HH:mm')}`;
          lines.push(`• (${timeStr}) ${ev.getTitle()}`);
        });
      }
    }
    lines.push('');
  } else {
    // [듀얼 캘린더 모드]: 분리된 서브 캘린더가 존재할 때만 2개로 분리 출력
    lines.push('📌 【개인 일정】');
    if (personalCal) {
      const pEvents = personalCal.getEvents(startOfDay, endOfDay);
      if (pEvents.length === 0) {
        lines.push('• 예정된 개인 일정이 없습니다.');
      } else {
        pEvents.forEach(ev => {
          const timeStr = ev.isAllDayEvent()
            ? '종일'
            : `${Utilities.formatDate(ev.getStartTime(), timeZone, 'HH:mm')}~${Utilities.formatDate(ev.getEndTime(), timeZone, 'HH:mm')}`;
          lines.push(`• (${timeStr}) ${ev.getTitle()}`);
        });
      }
    }
    lines.push('');

    lines.push('🏫 【학교/업무 일정】');
    const workCal = CalendarApp.getCalendarById(config.WORK_CALENDAR_ID);
    if (workCal) {
      const wEvents = workCal.getEvents(startOfDay, endOfDay);
      if (wEvents.length === 0) {
        lines.push('• 예정된 학교/업무 일정이 없습니다.');
      } else {
        wEvents.forEach(ev => {
          const timeStr = ev.isAllDayEvent()
            ? '종일'
            : `${Utilities.formatDate(ev.getStartTime(), timeZone, 'HH:mm')}~${Utilities.formatDate(ev.getEndTime(), timeZone, 'HH:mm')}`;
          lines.push(`• (${timeStr}) ${ev.getTitle()}`);
        });
      }
    }
    lines.push('');
  }

  // 미완료 Tasks 분류 (오늘 마감 vs 향후 7일 이내 날짜·요일별)
  const taskList = Tasks.Tasks.list('@default', { showCompleted: false });
  const allTasks = taskList.items || [];

  const dailyTasks = [];
  const weeklyTaskMap = {};

  allTasks.forEach(t => {
    const dueYmd = t.due ? t.due.substring(0, 10) : todayYmd;

    if (dueYmd <= todayYmd) {
      const overdueTag = (dueYmd < todayYmd) ? ` (⚠️기한지남: ${dueYmd})` : '';
      dailyTasks.push(`• ${t.title}${overdueTag}`);
    } else if (dueYmd <= next7DaysYmd) {
      if (!weeklyTaskMap[dueYmd]) {
        weeklyTaskMap[dueYmd] = [];
      }
      weeklyTaskMap[dueYmd].push(t.title);
    }
  });

  lines.push('🔥 【오늘 할 일 (일간)】');
  if (dailyTasks.length === 0) {
    lines.push('• 오늘 예정된 할 일이 없습니다.');
  } else {
    dailyTasks.forEach(line => lines.push(line));
  }
  lines.push('');

  lines.push('🗓️ 【향후 7일 할 일 (주간)】');
  const sortedDates = Object.keys(weeklyTaskMap).sort();

  if (sortedDates.length === 0) {
    lines.push('• 향후 7일 이내 예정된 할 일이 없습니다.');
  } else {
    sortedDates.forEach(dateStr => {
      const parts = dateStr.split('-');
      const dayOfWeekStr = getKoreanDayNameFromYmd(dateStr);
      const monthDayStr = `${parts[1]}/${parts[2]}`;

      lines.push(`▸ ${monthDayStr} (${dayOfWeekStr})`);
      weeklyTaskMap[dateStr].forEach(taskTitle => {
        lines.push(`  • ${taskTitle}`);
      });
    });
  }

  sendTelegramMessage(config.MY_CHAT_ID, lines.join('\n'));
}

// 1-2. [내일 브리핑] 내일 하루의 일정 및 업무 사전 브리핑
function sendTomorrowBriefing() {
  const config = getConfig();
  const timeZone = 'Asia/Seoul';

  const now = new Date();
  const todayYmd = Utilities.formatDate(now, timeZone, 'yyyy-MM-dd');
  const todayStart = new Date(`${todayYmd}T00:00:00+09:00`);
  const startOfDay = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000);
  const tomorrowYmd = Utilities.formatDate(startOfDay, timeZone, 'yyyy-MM-dd');
  const endOfDay = new Date(`${tomorrowYmd}T23:59:59.999+09:00`);

  const tomorrowDayName = getKoreanDayNameFromYmd(tomorrowYmd);
  const tomorrowTitleStr = `${tomorrowYmd} (${tomorrowDayName})`;

  const next7DaysDate = new Date(startOfDay.getTime() + 7 * 24 * 60 * 60 * 1000);
  const next7DaysYmd = Utilities.formatDate(next7DaysDate, timeZone, 'yyyy-MM-dd');

  const lines = [`🌙 [${tomorrowTitleStr}] 내일의 일정 및 할 일 사전 브리핑입니다!\n`];

  const hasWork = hasSeparateWorkCalendar(config);

  // 캘린더 일정 조회 (단일 모드: 통합 1회 조회 / 듀얼 모드: 개인 및 학교 분리 조회)
  const personalCal = (config.PERSONAL_CALENDAR_ID === 'primary')
    ? CalendarApp.getDefaultCalendar()
    : CalendarApp.getCalendarById(config.PERSONAL_CALENDAR_ID);

  if (!hasWork) {
    // [단일 캘린더 모드]: 서브 캘린더가 없거나 primary와 같으면 중복 없이 단일 섹션으로 출력
    lines.push('📅 【내일의 일정】');
    if (personalCal) {
      const pEvents = personalCal.getEvents(startOfDay, endOfDay);
      if (pEvents.length === 0) {
        lines.push('• 예정된 내일 일정이 없습니다.');
      } else {
        pEvents.forEach(ev => {
          const timeStr = ev.isAllDayEvent()
            ? '종일'
            : `${Utilities.formatDate(ev.getStartTime(), timeZone, 'HH:mm')}~${Utilities.formatDate(ev.getEndTime(), timeZone, 'HH:mm')}`;
          lines.push(`• (${timeStr}) ${ev.getTitle()}`);
        });
      }
    }
    lines.push('');
  } else {
    // [듀얼 캘린더 모드]: 분리된 서브 캘린더가 존재할 때만 2개로 분리 출력
    lines.push('📌 【개인 일정】');
    if (personalCal) {
      const pEvents = personalCal.getEvents(startOfDay, endOfDay);
      if (pEvents.length === 0) {
        lines.push('• 예정된 개인 일정이 없습니다.');
      } else {
        pEvents.forEach(ev => {
          const timeStr = ev.isAllDayEvent()
            ? '종일'
            : `${Utilities.formatDate(ev.getStartTime(), timeZone, 'HH:mm')}~${Utilities.formatDate(ev.getEndTime(), timeZone, 'HH:mm')}`;
          lines.push(`• (${timeStr}) ${ev.getTitle()}`);
        });
      }
    }
    lines.push('');

    lines.push('🏫 【학교/업무 일정】');
    const workCal = CalendarApp.getCalendarById(config.WORK_CALENDAR_ID);
    if (workCal) {
      const wEvents = workCal.getEvents(startOfDay, endOfDay);
      if (wEvents.length === 0) {
        lines.push('• 예정된 학교/업무 일정이 없습니다.');
      } else {
        wEvents.forEach(ev => {
          const timeStr = ev.isAllDayEvent()
            ? '종일'
            : `${Utilities.formatDate(ev.getStartTime(), timeZone, 'HH:mm')}~${Utilities.formatDate(ev.getEndTime(), timeZone, 'HH:mm')}`;
          lines.push(`• (${timeStr}) ${ev.getTitle()}`);
        });
      }
    }
    lines.push('');
  }

  // 미완료 Tasks 분류 (내일 마감 vs 이후 7일 이내 업무)
  const taskList = Tasks.Tasks.list('@default', { showCompleted: false });
  const allTasks = taskList.items || [];

  const tomorrowTasks = [];
  const weeklyTaskMap = {};

  allTasks.forEach(t => {
    const dueYmd = t.due ? t.due.substring(0, 10) : '';

    if (dueYmd && dueYmd <= tomorrowYmd) {
      const overdueTag = (dueYmd < tomorrowYmd) ? ` (⚠️기한지남: ${dueYmd})` : '';
      tomorrowTasks.push(`• ${t.title}${overdueTag}`);
    } else if (dueYmd && dueYmd <= next7DaysYmd) {
      if (!weeklyTaskMap[dueYmd]) {
        weeklyTaskMap[dueYmd] = [];
      }
      weeklyTaskMap[dueYmd].push(t.title);
    }
  });

  lines.push('🔥 【내일 할 일】');
  if (tomorrowTasks.length === 0) {
    lines.push('• 내일 예정된 할 일이 없습니다.');
  } else {
    tomorrowTasks.forEach(line => lines.push(line));
  }
  lines.push('');

  lines.push('🗓️ 【향후 7일 할 일】');
  const sortedDates = Object.keys(weeklyTaskMap).sort();

  if (sortedDates.length === 0) {
    lines.push('• 향후 7일 이내 예정된 할 일이 없습니다.');
  } else {
    sortedDates.forEach(dateStr => {
      const parts = dateStr.split('-');
      const dayOfWeekStr = getKoreanDayNameFromYmd(dateStr);
      const monthDayStr = `${parts[1]}/${parts[2]}`;

      lines.push(`▸ ${monthDayStr} (${dayOfWeekStr})`);
      weeklyTaskMap[dateStr].forEach(taskTitle => {
        lines.push(`  • ${taskTitle}`);
      });
    });
  }

  sendTelegramMessage(config.MY_CHAT_ID, lines.join('\n'));
}

// 1-3. [주간 브리핑] 향후 7일간의 일정·업무 일자별 그룹화 (빈 날짜 완전 생략)
function sendWeeklyBriefing() {
  const config = getConfig();
  const timeZone = 'Asia/Seoul';

  const now = new Date();
  const todayYmd = Utilities.formatDate(now, timeZone, 'yyyy-MM-dd');
  const startDate = new Date(`${todayYmd}T00:00:00+09:00`);
  const endDate = new Date(startDate.getTime() + 7 * 24 * 60 * 60 * 1000 - 1);

  const startYmd = Utilities.formatDate(startDate, timeZone, 'MM/dd');
  const endYmd = Utilities.formatDate(endDate, timeZone, 'MM/dd');

  const hasWork = hasSeparateWorkCalendar(config);

  const personalCal = (config.PERSONAL_CALENDAR_ID === 'primary')
    ? CalendarApp.getDefaultCalendar()
    : CalendarApp.getCalendarById(config.PERSONAL_CALENDAR_ID);
  const workCal = hasWork ? CalendarApp.getCalendarById(config.WORK_CALENDAR_ID) : null;

  const taskList = Tasks.Tasks.list('@default', { showCompleted: false });
  const allTasks = taskList.items || [];

  const dayBlocks = [];

  for (let offset = 0; offset < 7; offset++) {
    const dayStart = new Date(startDate.getTime() + offset * 24 * 60 * 60 * 1000);
    const curYmd = Utilities.formatDate(dayStart, timeZone, 'yyyy-MM-dd');
    const dayEnd = new Date(`${curYmd}T23:59:59.999+09:00`);

    const curMd = Utilities.formatDate(dayStart, timeZone, 'MM/dd');
    const dayOfWeekStr = getKoreanDayNameFromYmd(curYmd);

    const dayEvents = [];
    const dayTasks = [];

    // 1. 개인/통합 일정 수집
    if (personalCal) {
      const pEvents = personalCal.getEvents(dayStart, dayEnd);
      pEvents.forEach(ev => {
        const timeStr = ev.isAllDayEvent()
          ? '종일'
          : `${Utilities.formatDate(ev.getStartTime(), timeZone, 'HH:mm')}~${Utilities.formatDate(ev.getEndTime(), timeZone, 'HH:mm')}`;
        const prefix = hasWork ? '[개인] ' : '';
        dayEvents.push(`  • ${prefix}(${timeStr}) ${ev.getTitle()}`);
      });
    }

    // 2. 학교 일정 수집 (서브 캘린더가 분리되어 있을 때만 실행)
    if (workCal) {
      const wEvents = workCal.getEvents(dayStart, dayEnd);
      wEvents.forEach(ev => {
        const timeStr = ev.isAllDayEvent()
          ? '종일'
          : `${Utilities.formatDate(ev.getStartTime(), timeZone, 'HH:mm')}~${Utilities.formatDate(ev.getEndTime(), timeZone, 'HH:mm')}`;
        dayEvents.push(`  • [학교] (${timeStr}) ${ev.getTitle()}`);
      });
    }

    // 3. 해당 날짜 마감 Tasks 수집 (첫째 날은 기한 지난 미완료 업무도 함께 포함)
    allTasks.forEach(t => {
      const dueYmd = t.due ? t.due.substring(0, 10) : '';
      if (dueYmd === curYmd) {
        dayTasks.push(`  • ${t.title}`);
      } else if (offset === 0 && dueYmd && dueYmd < curYmd) {
        dayTasks.push(`  • ${t.title} (⚠️기한지남: ${dueYmd})`);
      }
    });

    // 4. [안 2] 일자별 블록 내에서 일정(📅 일정)과 마감 업무(🔥 업무) 서브섹션 명확히 분리
    if (dayEvents.length > 0 || dayTasks.length > 0) {
      const sectionLines = [`▸ ${curMd} (${dayOfWeekStr})`];

      if (dayEvents.length > 0) {
        sectionLines.push('  📅 일정');
        dayEvents.forEach(line => sectionLines.push(line));
      }

      if (dayTasks.length > 0) {
        sectionLines.push('  🔥 할 일');
        dayTasks.forEach(line => sectionLines.push(line));
      }

      dayBlocks.push(sectionLines.join('\n'));
    }
  }

  const lines = [
    `📅 【향후 7일간 주간 종합 브리핑 (${startYmd} ~ ${endYmd})】`,
    ''
  ];

  if (dayBlocks.length === 0) {
    lines.push('✨ 향후 7일간 예정된 일정 및 할 일이 없습니다. 여유로운 한 주 보내세요!');
  } else {
    lines.push(dayBlocks.join('\n\n'));
  }

  sendTelegramMessage(config.MY_CHAT_ID, lines.join('\n'));
}

// ============================================================================
// 2. KST 정밀 연쇄 스케줄러 알고리즘 및 핸들러 (오늘 / 내일 / 주간)
// ============================================================================

/**
 * 등록된 스케줄 목록 중 현재 한국 시각(KST) 이후 가장 빠르게 도래하는 시각 1개 계산 (향후 14일 탐색)
 */
function calculateNextTargetDate(schedules) {
  if (!schedules || schedules.length === 0) return null;
  const timeZone = 'Asia/Seoul';
  const now = new Date();
  const todayYmd = Utilities.formatDate(now, timeZone, 'yyyy-MM-dd');
  const todayStart = new Date(`${todayYmd}T00:00:00+09:00`);
  const candidateDates = [];

  for (let offset = 0; offset <= 14; offset++) {
    const targetDay = new Date(todayStart.getTime() + offset * 24 * 60 * 60 * 1000);
    const dayYmd = Utilities.formatDate(targetDay, timeZone, 'yyyy-MM-dd');
    const dayName = getKoreanDayNameFromYmd(dayYmd);

    schedules.forEach(item => {
      if (item.days && item.days.includes(dayName)) {
        const candidate = new Date(`${dayYmd}T${item.time}:00+09:00`);
        if (candidate.getTime() > now.getTime() + 60000) {
          candidateDates.push(candidate);
        }
      }
    });
  }

  if (candidateDates.length === 0) return null;
  candidateDates.sort((a, b) => a.getTime() - b.getTime());
  return candidateDates[0];
}

// 2-1. [오늘 브리핑 스케줄러]
function sendScheduledBriefing() {
  try {
    sendMorningBriefing();
  } finally {
    scheduleNextBriefingTrigger();
  }
}

function scheduleNextBriefingTrigger() {
  const timeZone = 'Asia/Seoul';
  const triggers = ScriptApp.getProjectTriggers();
  for (let i = 0; i < triggers.length; i++) {
    const fnName = triggers[i].getHandlerFunction();
    if (fnName === 'sendScheduledBriefing' || fnName === 'sendMorningBriefing') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }

  if (!isBriefingEnabled()) {
    return '일시 중지됨 (OFF)';
  }

  const schedules = getBriefingSchedules();
  const nextTarget = calculateNextTargetDate(schedules);

  if (!nextTarget) {
    return '시각 없음';
  }

  ScriptApp.newTrigger('sendScheduledBriefing')
    .timeBased()
    .at(nextTarget)
    .create();

  const formatted = Utilities.formatDate(nextTarget, timeZone, 'yyyy-MM-dd HH:mm (E)');
  console.log(`다음 오늘 브리핑 트리거 예약 완료: ${formatted}`);
  return formatted;
}

// 2-2. [내일 브리핑 스케줄러]
function sendScheduledTomorrowBriefing() {
  try {
    sendTomorrowBriefing();
  } finally {
    scheduleNextTomorrowBriefingTrigger();
  }
}

function scheduleNextTomorrowBriefingTrigger() {
  const timeZone = 'Asia/Seoul';
  const triggers = ScriptApp.getProjectTriggers();
  for (let i = 0; i < triggers.length; i++) {
    const fnName = triggers[i].getHandlerFunction();
    if (fnName === 'sendScheduledTomorrowBriefing' || fnName === 'sendTomorrowBriefing') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }

  if (!isTomorrowBriefingEnabled()) {
    return '일시 중지됨 (OFF)';
  }

  const schedules = getTomorrowBriefingSchedules();
  const nextTarget = calculateNextTargetDate(schedules);

  if (!nextTarget) {
    return '시각 없음';
  }

  ScriptApp.newTrigger('sendScheduledTomorrowBriefing')
    .timeBased()
    .at(nextTarget)
    .create();

  const formatted = Utilities.formatDate(nextTarget, timeZone, 'yyyy-MM-dd HH:mm (E)');
  console.log(`다음 내일 브리핑 트리거 예약 완료: ${formatted}`);
  return formatted;
}

// 2-3. [주간 브리핑 스케줄러]
function sendScheduledWeeklyBriefing() {
  try {
    sendWeeklyBriefing();
  } finally {
    scheduleNextWeeklyBriefingTrigger();
  }
}

function scheduleNextWeeklyBriefingTrigger() {
  const timeZone = 'Asia/Seoul';
  const triggers = ScriptApp.getProjectTriggers();
  for (let i = 0; i < triggers.length; i++) {
    const fnName = triggers[i].getHandlerFunction();
    if (fnName === 'sendScheduledWeeklyBriefing' || fnName === 'sendWeeklyBriefing') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }

  if (!isWeeklyBriefingEnabled()) {
    return '일시 중지됨 (OFF)';
  }

  const schedules = getWeeklyBriefingSchedules();
  const nextTarget = calculateNextTargetDate(schedules);

  if (!nextTarget) {
    return '시각 없음';
  }

  ScriptApp.newTrigger('sendScheduledWeeklyBriefing')
    .timeBased()
    .at(nextTarget)
    .create();

  const formatted = Utilities.formatDate(nextTarget, timeZone, 'yyyy-MM-dd HH:mm (E)');
  console.log(`다음 주간 브리핑 트리거 예약 완료: ${formatted}`);
  return formatted;
}

// 2-4. [상태 진단 함수] 현재 구글 서버의 자동 브리핑 및 만료 타이머 상태 종합 점검
function checkCurrentTriggerStatus() {
  const timeZone = 'Asia/Seoul';
  const triggers = ScriptApp.getProjectTriggers();
  const nowStr = Utilities.formatDate(new Date(), timeZone, 'yyyy-MM-dd HH:mm:ss (E)');

  const tBriefingTriggers = triggers.filter(tr => tr.getHandlerFunction() === 'sendScheduledBriefing');
  const tTomorrowTriggers = triggers.filter(tr => tr.getHandlerFunction() === 'sendScheduledTomorrowBriefing');
  const tWeeklyTriggers = triggers.filter(tr => tr.getHandlerFunction() === 'sendScheduledWeeklyBriefing');
  const tPendingTriggers = triggers.filter(tr => tr.getHandlerFunction() === 'handlePendingTimeoutAlarm');
  const tUndoTriggers = triggers.filter(tr => tr.getHandlerFunction() === 'handleUndoTimeoutAlarm');

  const todayOn = isBriefingEnabled();
  const tomorrowOn = isTomorrowBriefingEnabled();
  const weeklyOn = isWeeklyBriefingEnabled();

  const todayScheds = getBriefingSchedules();
  const tomorrowScheds = getTomorrowBriefingSchedules();
  const weeklyScheds = getWeeklyBriefingSchedules();

  let lines = [
    '🔍 【구글 서버 자동 브리핑 트리거 종합 점검】',
    `• 현재 한국 시각: ${nowStr}`,
    '',
    '1️⃣ 【오늘 브리핑】',
    `• 상태: ${todayOn ? '🟢 ON' : '🔴 OFF'} | 서버 타이머: ${tBriefingTriggers.length}개`,
    `• 설정: [${todayScheds.map(s => `${s.time}(${formatDays(s.days)})`).join(', ') || '없음'}]`,
    `• 다음 예정: ${todayOn ? scheduleNextBriefingTrigger() : '일시 중지됨'}`,
    '',
    '2️⃣ 【내일 브리핑】',
    `• 상태: ${tomorrowOn ? '🟢 ON' : '🔴 OFF'} | 서버 타이머: ${tTomorrowTriggers.length}개`,
    `• 설정: [${tomorrowScheds.map(s => `${s.time}(${formatDays(s.days)})`).join(', ') || '없음'}]`,
    `• 다음 예정: ${tomorrowOn ? scheduleNextTomorrowBriefingTrigger() : '일시 중지됨'}`,
    '',
    '3️⃣ 【주간 브리핑】',
    `• 상태: ${weeklyOn ? '🟢 ON' : '🔴 OFF'} | 서버 타이머: ${tWeeklyTriggers.length}개`,
    `• 설정: [${weeklyScheds.map(s => `${s.time}(${formatDays(s.days)})`).join(', ') || '없음'}]`,
    `• 다음 예정: ${weeklyOn ? scheduleNextWeeklyBriefingTrigger() : '일시 중지됨'}`,
    '',
    '4️⃣ 【임시 타이머 상태】',
    `• 확인 대기(30분): ${tPendingTriggers.length}개 가동 중`,
    `• 되돌리기(5분): ${tUndoTriggers.length}개 가동 중`
  ];

  return lines.join('\n');
}

// 2-5. 수동 실행용 헬퍼 함수
function startBriefingService() {
  setBriefingEnabled(true);
  const nextTimeStr = scheduleNextBriefingTrigger();
  const msg = `🔔 오늘 브리핑 활성화 완료 (다음 예정: ${nextTimeStr})`;
  const config = getConfig();
  sendTelegramMessage(config.MY_CHAT_ID, msg);
  Logger.log(msg);
}

// ============================================================================
// 3. 브리핑 설정 게터/세터 함수들
// ============================================================================

// 3-1. 오늘 브리핑 설정
function isBriefingEnabled() {
  const val = PropertiesService.getScriptProperties().getProperty('BRIEFING_ENABLED');
  return val !== 'false';
}

function setBriefingEnabled(enabledBool) {
  PropertiesService.getScriptProperties().setProperty('BRIEFING_ENABLED', enabledBool ? 'true' : 'false');
}

function getBriefingSchedules() {
  const props = PropertiesService.getScriptProperties();
  const val = props.getProperty('BRIEFING_SCHEDULES');
  if (val) {
    try {
      return JSON.parse(val);
    } catch (e) { }
  }
  // 하위 호환 마이그레이션 (기존 BRIEFING_TIMES)
  const legacyVal = props.getProperty('BRIEFING_TIMES');
  if (legacyVal) {
    try {
      const times = JSON.parse(legacyVal);
      if (Array.isArray(times) && times.length > 0) {
        const migrated = times.map(t => ({ time: t, days: [...KOR_DAY_NAMES] }));
        saveBriefingSchedules(migrated);
        return migrated;
      }
    } catch (e) { }
  }
  return [{ time: '07:30', days: [...KOR_DAY_NAMES] }];
}

function saveBriefingSchedules(schedules) {
  PropertiesService.getScriptProperties().setProperty('BRIEFING_SCHEDULES', JSON.stringify(schedules));
  // 레거시 키 동기화
  const times = schedules.map(s => s.time);
  PropertiesService.getScriptProperties().setProperty('BRIEFING_TIMES', JSON.stringify(times));
}

// 레거시 호환 게터/세터
function getBriefingTimes() {
  return getBriefingSchedules().map(s => s.time);
}

function saveBriefingTimes(timesArray) {
  const schedules = timesArray.map(t => ({ time: t, days: [...KOR_DAY_NAMES] }));
  saveBriefingSchedules(schedules);
}

// 3-2. 내일 브리핑 설정
function isTomorrowBriefingEnabled() {
  const val = PropertiesService.getScriptProperties().getProperty('TOMORROW_BRIEFING_ENABLED');
  return val !== 'false';
}

function setTomorrowBriefingEnabled(enabledBool) {
  PropertiesService.getScriptProperties().setProperty('TOMORROW_BRIEFING_ENABLED', enabledBool ? 'true' : 'false');
}

function getTomorrowBriefingSchedules() {
  const props = PropertiesService.getScriptProperties();
  const val = props.getProperty('TOMORROW_BRIEFING_SCHEDULES');
  if (val) {
    try {
      return JSON.parse(val);
    } catch (e) { }
  }
  return [{ time: '20:00', days: [...KOR_DAY_NAMES] }];
}

function saveTomorrowBriefingSchedules(schedules) {
  PropertiesService.getScriptProperties().setProperty('TOMORROW_BRIEFING_SCHEDULES', JSON.stringify(schedules));
}

// 3-3. 주간 브리핑 설정
function isWeeklyBriefingEnabled() {
  const val = PropertiesService.getScriptProperties().getProperty('WEEKLY_BRIEFING_ENABLED');
  return val !== 'false';
}

function setWeeklyBriefingEnabled(enabledBool) {
  PropertiesService.getScriptProperties().setProperty('WEEKLY_BRIEFING_ENABLED', enabledBool ? 'true' : 'false');
}

function getWeeklyBriefingSchedules() {
  const props = PropertiesService.getScriptProperties();
  const val = props.getProperty('WEEKLY_BRIEFING_SCHEDULES');
  if (val) {
    try {
      return JSON.parse(val);
    } catch (e) { }
  }
  return [{ time: '08:00', days: ['월'] }];
}

function saveWeeklyBriefingSchedules(schedules) {
  PropertiesService.getScriptProperties().setProperty('WEEKLY_BRIEFING_SCHEDULES', JSON.stringify(schedules));
}

// ============================================================================
// 4. 브리핑 추가/삭제 명령어 공통 처리 핸들러 (대화형 확인 키보드 연동)
// ============================================================================

/**
 * 카테고리별 명칭 반환
 */
function getBriefingCategoryName(category) {
  if (category === 'TOMORROW') return '내일 브리핑';
  if (category === 'WEEKLY') return '주간 브리핑';
  return '오늘 브리핑';
}

/**
 * 카테고리별 스케줄 가져오기
 */
function getCategorySchedules(category) {
  if (category === 'TOMORROW') return getTomorrowBriefingSchedules();
  if (category === 'WEEKLY') return getWeeklyBriefingSchedules();
  return getBriefingSchedules();
}

/**
 * 브리핑 시각 및 요일 추가 커맨드 공통 처리 함수
 */
function handleBriefingAddCommand(chatId, userText, category, config) {
  const catName = getBriefingCategoryName(category);
  const match = userText.match(/^\/(?:브리핑추가|briefing_add|내일브리핑추가|tbriefing_add|주간브리핑추가|wbriefing_add)\s+([01]\d|2[0-3]):([0-5]\d)(?:\s+(.*))?$/);

  if (!match) {
    const guideMsg = [
      '⚠️ 시간 입력 형식이 올바르지 않습니다.',
      '',
      '💡 올바른 입력 형식:',
      `• /${category === 'TOMORROW' ? '내일브리핑추가' : (category === 'WEEKLY' ? '주간브리핑추가' : '브리핑추가')} HH:mm [요일]`,
      '',
      '• 입력 예시:',
      '  - 07:30 ➔ 매일 07:30 등록',
      '  - 07:30 월,화 또는 07:30 월화 ➔ 월, 화 07:30 등록',
      '  - 08:00 평일 ➔ 월~금 08:00 등록',
      '  - 20:00 일요일 ➔ 일요일 20:00 등록'
    ].join('\n');

    sendTelegramMessage(chatId, guideMsg);
    return;
  }

  const time = `${match[1]}:${match[2]}`;
  const rawDays = match[3] || '';
  const parsedDays = parseDaysInput(rawDays);

  if (rawDays && (!parsedDays || parsedDays.length === 0)) {
    sendTelegramMessage(chatId, '⚠️ 요일 형식을 인식하지 못했습니다.\n• 예시: 월,화 또는 월화, 월요일, 평일, 주말, 매일');
    return;
  }

  // 요일 생략 시 '매일'로 자동 지정
  const targetDays = (!parsedDays || parsedDays.length === 0) ? [...KOR_DAY_NAMES] : parsedDays;

  const currentSchedules = getCategorySchedules(category);
  const existingIdx = currentSchedules.findIndex(s => s.time === time);

  let newSchedules = JSON.parse(JSON.stringify(currentSchedules));
  let beforeDaysStr = '없음';
  let afterDaysStr = formatDays(targetDays);

  if (existingIdx >= 0) {
    const existingDays = currentSchedules[existingIdx].days || [];
    beforeDaysStr = formatDays(existingDays);

    // 요일 합집합 (병합)
    const mergedDays = sortDays(Array.from(new Set([...existingDays, ...targetDays])));
    afterDaysStr = formatDays(mergedDays);

    if (existingDays.length === mergedDays.length && existingDays.every(d => mergedDays.includes(d))) {
      sendTelegramMessage(chatId, `ℹ️ [${time} (${beforeDaysStr})]은(는) 이미 ${catName} 목록에 동일하게 등록되어 있습니다.`);
      return;
    }

    newSchedules[existingIdx].days = mergedDays;
  } else {
    newSchedules.push({ time: time, days: targetDays });
  }

  newSchedules.sort((a, b) => a.time.localeCompare(b.time));

  const confirmPrompt = [
    `⏰ 【${catName} 예약 추가 확인】`,
    '',
    `[${time} (${formatDays(targetDays)})] 예약을 추가할까요?`,
    existingIdx >= 0 ? `• 기존 설정: [${time} (${beforeDaysStr})]\n• 병합 후 설정: [${time} (${afterDaysStr})]` : `• 추가 후 전체 시각:\n${formatScheduleList(newSchedules).join('\n')}`,
    '',
    `👉 아래 [확인] / [취소] 버튼을 누르거나, 채팅으로 "확인" 또는 "취소"를 입력해 주세요. (${config.PENDING_TIMEOUT_MIN || 30}분간 유효)`
  ].join('\n');

  const sentMsgId = sendTelegramMessage(chatId, confirmPrompt, getConfirmationInlineKeyboard());
  setPendingAction({
    category: category,
    action: 'ADD',
    time: time,
    days: targetDays,
    targetSchedules: newSchedules
  }, sentMsgId, chatId);
}

/**
 * 브리핑 시각 및 요일 삭제 커맨드 공통 처리 함수
 */
function handleBriefingDeleteCommand(chatId, userText, category, config) {
  const catName = getBriefingCategoryName(category);
  const match = userText.match(/^\/(?:브리핑삭제|briefing_delete|내일브리핑삭제|tbriefing_delete|주간브리핑삭제|wbriefing_delete)\s+([01]\d|2[0-3]):([0-5]\d)(?:\s+(.*))?$/);

  if (!match) {
    const guideMsg = [
      '⚠️ 삭제할 시간 형식이 올바르지 않습니다.',
      '',
      '💡 올바른 입력 형식:',
      `• /${category === 'TOMORROW' ? '내일브리핑삭제' : (category === 'WEEKLY' ? '주간브리핑삭제' : '브리핑삭제')} HH:mm [요일]`,
      '',
      '• 입력 예시:',
      '  - 15:30 ➔ 15:30에 등록된 모든 요일 예약 삭제',
      '  - 15:30 목 또는 15:30 목요일 ➔ 15:30 중 목요일 예약만 부분 삭제'
    ].join('\n');

    sendTelegramMessage(chatId, guideMsg);
    return;
  }

  const time = `${match[1]}:${match[2]}`;
  const rawDays = match[3] || '';
  const currentSchedules = getCategorySchedules(category);
  const existing = currentSchedules.find(s => s.time === time);

  if (!existing) {
    sendTelegramMessage(chatId, `ℹ️ [${time}] 시각은 ${catName} 목록에 존재하지 않습니다.\n• 목록 확인: /${category === 'TOMORROW' ? '내일브리핑목록' : (category === 'WEEKLY' ? '주간브리핑목록' : '브리핑목록')}`);
    return;
  }

  let newSchedules = JSON.parse(JSON.stringify(currentSchedules));
  let confirmPrompt = '';

  // 1) 요일 생략 시 ➔ 해당 시각의 모든 요일 일괄 삭제
  if (!rawDays.trim()) {
    newSchedules = newSchedules.filter(s => s.time !== time);
    confirmPrompt = [
      `🗑️ 【${catName} 예약 전체 삭제 확인】`,
      '',
      `[${time} (${formatDays(existing.days)})] 예약을 모두 삭제할까요?`,
      `• 삭제 후 남을 목록:\n${formatScheduleList(newSchedules).join('\n') || '  (등록된 브리핑 없음)'}`,
      '',
      `👉 아래 [확인] / [취소] 버튼을 누르거나, 채팅으로 "확인" 또는 "취소"를 입력해 주세요. (${config.PENDING_TIMEOUT_MIN || 30}분간 유효)`
    ].join('\n');
  } else {
    // 2) 요일 지정 시 ➔ 지정된 요일만 부분 삭제
    const parsedDays = parseDaysInput(rawDays);
    if (!parsedDays || parsedDays.length === 0) {
      sendTelegramMessage(chatId, '⚠️ 요일 형식을 인식하지 못했습니다.\n• 예시: 목 또는 목요일, 토,일 등');
      return;
    }

    const remainingDays = existing.days.filter(d => !parsedDays.includes(d));

    if (remainingDays.length === existing.days.length) {
      sendTelegramMessage(chatId, `ℹ️ [${time}] 예약에는 [${formatDays(parsedDays)}] 요일이 포함되어 있지 않습니다.\n• 현재 등록 요일: ${formatDays(existing.days)}`);
      return;
    }

    if (remainingDays.length === 0) {
      newSchedules = newSchedules.filter(s => s.time !== time);
    } else {
      const idx = newSchedules.findIndex(s => s.time === time);
      newSchedules[idx].days = sortDays(remainingDays);
    }

    confirmPrompt = [
      `🗑️ 【${catName} 요일 부분 삭제 확인】`,
      '',
      `[${time}] 예약에서 [${formatDays(parsedDays)}] 요일을 삭제할까요?`,
      `• 삭제 후 남을 요일: [${formatDays(remainingDays)}]`,
      '',
      `👉 아래 [확인] / [취소] 버튼을 누르거나, 채팅으로 "확인" 또는 "취소"를 입력해 주세요. (${config.PENDING_TIMEOUT_MIN || 30}분간 유효)`
    ].join('\n');
  }

  const sentMsgId = sendTelegramMessage(chatId, confirmPrompt, getConfirmationInlineKeyboard());
  setPendingAction({
    category: category,
    action: 'DELETE',
    time: time,
    days: rawDays ? parseDaysInput(rawDays) : null,
    targetSchedules: newSchedules
  }, sentMsgId, chatId);
}

// ============================================================================
// 5. 브리핑 및 일정 대기 상태 관리 헬퍼 (PropertiesService)
// ============================================================================

function getPendingAction() {
  const val = PropertiesService.getScriptProperties().getProperty('PENDING_BRIEFING_ACTION');
  return val ? JSON.parse(val) : null;
}

function setPendingAction(actionObj, messageId, chatId) {
  if (!actionObj) {
    clearPendingAction();
    return;
  }
  const config = getConfig();
  actionObj._createdAt = Date.now();
  if (messageId) actionObj._messageId = messageId;
  if (chatId) actionObj._chatId = chatId;

  PropertiesService.getScriptProperties().setProperty('PENDING_BRIEFING_ACTION', JSON.stringify(actionObj));

  // 30분 후 자동 취소 알림을 발송하는 구글 정밀 타이머 예약
  schedulePendingTimeoutTrigger(config.PENDING_TIMEOUT_MIN || 30);
}

function clearPendingAction() {
  PropertiesService.getScriptProperties().deleteProperty('PENDING_BRIEFING_ACTION');
  if (!getPendingRegistration()) {
    cancelPendingTimeoutTrigger();
  }
}

// [사전 확인 대화] 일정 및 Tasks 등록 전 대기 상태 관리 (자동 만료 정밀 타이머 연동)
function getPendingRegistration() {
  const val = PropertiesService.getScriptProperties().getProperty('PENDING_REGISTRATION');
  return val ? JSON.parse(val) : null;
}

function setPendingRegistration(dataObj, messageId, chatId, rawText) {
  if (!dataObj) {
    clearPendingRegistration();
    return;
  }
  const config = getConfig();
  dataObj._createdAt = Date.now();
  if (messageId) dataObj._messageId = messageId;
  if (chatId) dataObj._chatId = chatId;
  if (rawText) dataObj._rawText = String(rawText).trim();

  PropertiesService.getScriptProperties().setProperty('PENDING_REGISTRATION', JSON.stringify(dataObj));

  // 30분 후 자동 취소 알림을 발송하는 구글 정밀 트리거 예약
  schedulePendingTimeoutTrigger(config.PENDING_TIMEOUT_MIN || 30);
}

// [타임아웃 판정 헬퍼] 설정된 대기 유효시간(기본 30분) 초과 여부 확인
function isPendingExpired(pendingObj, timeoutMinutes) {
  if (!pendingObj || !pendingObj._createdAt) return false;
  const timeoutMs = (timeoutMinutes || 30) * 60 * 1000;
  return (Date.now() - pendingObj._createdAt) > timeoutMs;
}

function clearPendingRegistration() {
  PropertiesService.getScriptProperties().deleteProperty('PENDING_REGISTRATION');
  // 대기 작업이 완료되거나 취소되면 30분 만료 트리거도 정리
  if (!getPendingAction()) {
    cancelPendingTimeoutTrigger();
  }
}

// [타임아웃 트리거 1] 30분 도래 시 실행할 정밀 타이머 등록
function schedulePendingTimeoutTrigger(timeoutMinutes) {
  cancelPendingTimeoutTrigger(); // 기존 만료 트리거 중복 방지

  const runAt = new Date(Date.now() + (timeoutMinutes * 60 * 1000));
  ScriptApp.newTrigger('handlePendingTimeoutAlarm')
    .timeBased()
    .at(runAt)
    .create();
}

// [타임아웃 트리거 2] 만료 트리거 해제
function cancelPendingTimeoutTrigger() {
  const triggers = ScriptApp.getProjectTriggers();
  for (let i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'handlePendingTimeoutAlarm') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
}

// [타임아웃 트리거 3] 정확히 30분이 지난 순간 구글 서버에서 자동 실행되어 즉시 취소 알림 발송!
function handlePendingTimeoutAlarm() {
  try {
    cancelPendingTimeoutTrigger();
    const config = getConfig();
    const defaultChatId = config.MY_CHAT_ID;

    // 1. 일정/할 일 대기 상태 만료 처리
    const pendingReg = getPendingRegistration();
    if (pendingReg && isPendingExpired(pendingReg, config.PENDING_TIMEOUT_MIN)) {
      clearPendingRegistration();
      const targetChatId = pendingReg._chatId || defaultChatId;
      if (pendingReg._messageId && targetChatId) {
        removeMessageReplyMarkup(targetChatId, pendingReg._messageId);
      }
      if (targetChatId) {
        const timeoutNotice = [
          `⌛ 【대기 시간 만료 알림】`,
          '',
          `확인 대기 시간(${config.PENDING_TIMEOUT_MIN || 30}분)이 경과하여 등록 작업이 자동으로 취소되었습니다.`,
          '',
          '등록을 원하시면 일정이나 할 일을 다시 입력해 주세요.'
        ].join('\n');
        sendTelegramMessage(targetChatId, timeoutNotice);
      }
    }

    // 2. 브리핑 시간 추가/삭제 대기 상태 만료 처리
    const pendingBriefing = getPendingAction();
    if (pendingBriefing && isPendingExpired(pendingBriefing, config.PENDING_TIMEOUT_MIN)) {
      clearPendingAction();
      const targetChatId = pendingBriefing._chatId || defaultChatId;
      if (pendingBriefing._messageId && targetChatId) {
        removeMessageReplyMarkup(targetChatId, pendingBriefing._messageId);
      }
      if (targetChatId) {
        const timeoutNotice = [
          `⌛ 【대기 시간 만료 알림】`,
          '',
          `브리핑 시간 변경 대기 시간(${config.PENDING_TIMEOUT_MIN || 30}분)이 경과하여 작업이 자동으로 취소되었습니다.`,
          '',
          '변경을 원하시면 다시 /브리핑추가 또는 /브리핑삭제 명령어를 입력해 주세요.'
        ].join('\n');
        sendTelegramMessage(targetChatId, timeoutNotice);
      }
    }
  } catch (err) {
    console.error('handlePendingTimeoutAlarm 실행 오류:', err);
  }
}

/**
 * 슬래시(/) 명령어 실행 시 이전 대기 작업을 자동으로 취소하고 사용자에게 안내하는 함수
 */
function checkAndClearPendingOnCommand(chatId) {
  const pendingReg = getPendingRegistration();
  const pendingBriefing = getPendingAction();

  if (pendingReg) {
    if (pendingReg._messageId) {
      removeMessageReplyMarkup(chatId, pendingReg._messageId);
    }
    clearPendingRegistration();
    sendTelegramMessage(
      chatId,
      'ℹ️ 새로운 명령어가 입력되어, 이전에 대기 중이던 [일정 및 할 일 등록] 작업이 자동으로 취소되었습니다.'
    );
  }

  if (pendingBriefing) {
    if (pendingBriefing._messageId) {
      removeMessageReplyMarkup(chatId, pendingBriefing._messageId);
    }
    clearPendingAction();
    sendTelegramMessage(
      chatId,
      'ℹ️ 새로운 명령어가 입력되어, 이전에 대기 중이던 [브리핑 추가/삭제] 작업이 자동으로 취소되었습니다.'
    );
  }
}

/**
 * ----------------------------------------------------------------------------
 * [PART 8] 테스트 및 텔레그램 봇 메뉴 자동 등록 함수
 * ----------------------------------------------------------------------------
 */
function testBotLogic() {
  const config = getConfig();
  const sampleAnnouncement = `📢 2학기 동료 장학(수업 나눔 주간) 수업 공개 안내
1. 동료 장학 기간 : 10. 26.(월) ~ 10. 30.(금)
2. 협조 사항(수업이 있는 모든 교사 및 강사)
 가. 동료 장학 공개 수업 날짜 및 교시를 아래 구글스프레드시트에 10월 19일(월)까지 작성 부탁드립니다.
     수업참관에 혼선이 없도록 수업 장소, 날짜, 교시를 정확하게 작성해주시기 바랍니다. (3학년 당겨오기 수업 제외)
     ⇨ https://example.com/schedule (동료 장학 기간 수업 중 한 시간 선택하여 작성함)
 나. 공개 수업 지도안 파일(첨부)을 쿨박스에 10월 19일(월)까지 업로드 부탁드립니다.
 다. 동료장학 수업참관록 제출에 대해서는 다시 연락드리겠습니다.
수고하십시오.`;

  Logger.log('1. 학교 공지문 Gemini 자연어 분석 시작...');
  const parsed = parseWithGemini(sampleAnnouncement, config);
  Logger.log('추출된 JSON:\n' + JSON.stringify(parsed, null, 2));

  Logger.log('2. 일정 충돌(더블 부킹) 감지 테스트...');
  const mockEvents = [
    {
      title: '학부모 상담',
      isAllDay: false,
      startTime: '2026-10-26T14:00:00+09:00',
      endTime: '2026-10-26T15:00:00+09:00'
    }
  ];
  const conflicts = checkScheduleConflicts(mockEvents, config);
  Logger.log('충돌 감지 결과: ' + JSON.stringify(conflicts));

  Logger.log('3. 사전 확인 미리보기 생성 테스트...');
  const initialPrompt = buildPreRegistrationPrompt(parsed.events || [], parsed.tasks || [], config, false, conflicts);
  Logger.log('생성된 미리보기 문구:\n' + initialPrompt);

  Logger.log('4. 자연어 대화형 수정 테스트 (지도안 업로드 마감일을 10월 21일로 변경)...');
  const modified = modifyWithGemini(parsed, '지도안 파일 쿨박스 업로드 마감일을 10월 21일 수요일로 바꿔줘', config);
  Logger.log('수정 반영된 JSON:\n' + JSON.stringify(modified, null, 2));

  const modifiedPrompt = buildPreRegistrationPrompt(modified.events || [], modified.tasks || [], config, true);
  Logger.log('수정된 미리보기 문구:\n' + modifiedPrompt);

  Logger.log('5. 텔레그램 미리보기 알림 발송 테스트...');
  sendTelegramMessage(config.MY_CHAT_ID, '[GAS 복합 공지문 테스트 실행 완료]\n\n' + modifiedPrompt);

  Logger.log('6. 다음 브리핑 트리거 예약 점검 (오늘/내일/주간)...');
  scheduleNextBriefingTrigger();
  scheduleNextTomorrowBriefingTrigger();
  scheduleNextWeeklyBriefingTrigger();

  Logger.log('7. 타임아웃 만료 판정 로직 테스트...');
  const mockOldRegistration = {
    events: [{ title: '테스트용 오래된 일정' }],
    tasks: [],
    _createdAt: Date.now() - (35 * 60 * 1000)
  };
  const isExpiredResult = isPendingExpired(mockOldRegistration, config.PENDING_TIMEOUT_MIN);
  Logger.log(`35분 경과 데이터 만료 여부 판정: ${isExpiredResult} (true여야 정상)`);

  Logger.log('8. 5분 되돌리기 타이머 및 다중 등록 연쇄 스케줄링 검증...');
  const testRegId = saveRegistrationRecord([{ eventId: 'ev_test', title: '테스트 일정' }], [], '12345', 9999);
  updateRegistrationRecordMessage(testRegId, '12345', 10000);
  scheduleUndoTimeoutTrigger(config.UNDO_TIMEOUT_MIN || 5);
  cancelUndoTimeoutTrigger();
  Logger.log('되돌리기 타이머 예약 및 해제 정상 작동 완료.');

  Logger.log('✅ 오늘·내일·주간 브리핑, 요일별 스케줄러, 멀티모달 파이프라인, 버튼 만료/되돌리기 연쇄 타이머 종합 테스트가 성공적으로 완료되었습니다!');
}

/**
 * ----------------------------------------------------------------------------
 * [텔레그램 봇 메뉴 자동 등록 함수] setTelegramBotMenu
 *
 * ⚠️ [중요 연동 안내]
 * 본 함수의 commands 배열은 [PART 2] doPost 내 '/명령어' 안내문과 1:1로 일치해야 합니다.
 * '/명령어' 안내문이 수정되거나 새로운 명령어가 추가/변경될 경우,
 * 본 함수의 commands 배열도 반드시 동일하게 갱신해 주신 뒤 setTelegramBotMenu()를 실행해 주세요.
 * (텔레그램 규격: command는 영문 소문자·숫자·언더스코어만 가능, 최대 100개 지원)
 * ----------------------------------------------------------------------------
 */
function setTelegramBotMenu() {
  const config = getConfig();
  if (!config.TELEGRAM_BOT_TOKEN) {
    throw new Error('TELEGRAM_BOT_TOKEN이 설정되지 않았습니다.');
  }

  const url = `https://api.telegram.org/bot${config.TELEGRAM_BOT_TOKEN}/setMyCommands`;

  const commands = [
    // 1. 즉시 조회
    { command: 'menu', description: '/명령어 - 전체 명령어 목록 및 사용 가이드' },
    { command: 'briefing', description: '/브리핑 - 오늘의 일정 및 일간·주간 할 일 즉시 조회' },
    { command: 'tbriefing', description: '/내일브리핑 - 내일의 일정 및 할 일 사전 조회' },
    { command: 'wbriefing', description: '/주간브리핑 - 향후 7일간의 주간 종합 브리핑 조회' },
    { command: 'tasks', description: '/할일 - 현재 미완료 할 일 목록 번호순 조회' },

    // 2. 오늘 브리핑 관리
    { command: 'briefing_on', description: '/브리핑시작 - 오늘 브리핑 자동 발송 켜기 (ON)' },
    { command: 'briefing_off', description: '/브리핑중지 - 오늘 브리핑 자동 발송 일시 정지 (OFF)' },
    { command: 'briefing_list', description: '/브리핑목록 - 설정된 오늘 브리핑 시각 및 상태 확인' },
    { command: 'briefing_add', description: '/브리핑추가 - 새 예약 추가 (/브리핑추가 HH:mm [요일])' },
    { command: 'briefing_delete', description: '/브리핑삭제 - 예약 삭제 (/브리핑삭제 HH:mm [요일])' },

    // 3. 내일 브리핑 관리
    { command: 'tbriefing_on', description: '/내일브리핑시작 - 내일 브리핑 자동 발송 켜기 (ON)' },
    { command: 'tbriefing_off', description: '/내일브리핑중지 - 내일 브리핑 자동 발송 일시 정지 (OFF)' },
    { command: 'tbriefing_list', description: '/내일브리핑목록 - 설정된 내일 브리핑 시각 및 상태 확인' },
    { command: 'tbriefing_add', description: '/내일브리핑추가 - 내일 예약 추가 (/내일브리핑추가 HH:mm [요일])' },
    { command: 'tbriefing_delete', description: '/내일브리핑삭제 - 내일 예약 삭제 (/내일브리핑삭제 HH:mm [요일])' },

    // 4. 주간 브리핑 관리
    { command: 'wbriefing_on', description: '/주간브리핑시작 - 주간 브리핑 자동 발송 켜기 (ON)' },
    { command: 'wbriefing_off', description: '/주간브리핑중지 - 주간 브리핑 자동 발송 일시 정지 (OFF)' },
    { command: 'wbriefing_list', description: '/주간브리핑목록 - 설정된 주간 브리핑 시각 및 상태 확인' },
    { command: 'wbriefing_add', description: '/주간브리핑추가 - 주간 예약 추가 (/주간브리핑추가 HH:mm [요일])' },
    { command: 'wbriefing_delete', description: '/주간브리핑삭제 - 주간 예약 삭제 (/주간브리핑삭제 HH:mm [요일])' },

    // 5. 시스템 및 설정
    { command: 'settings', description: '/설정 - 미니앱 브리핑 설정 센터 열기' },
    { command: 'bot_profile', description: '/스케줄봇프로필 - 텔레그램 봇 프로필 사진 웹앱 동기화' },
    { command: 'trigger', description: '/트리거확인 - 구글 서버 3종 자동 발송 타이머 종합 점검' },
    { command: 'start', description: '/start - 봇 연결 상태 및 본인 Chat ID 확인' }
  ];

  const payload = {
    commands: commands
  };

  const options = {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };

  const res = UrlFetchApp.fetch(url, options);
  Logger.log('텔레그램 봇 메뉴 등록 결과: ' + res.getContentText());
}

/**
 * 현재 텔레그램 서버에 등록된 웹훅 상태 및 에러 조회
 */
function checkWebhookInfo() {
  const config = getConfig();
  if (!config.TELEGRAM_BOT_TOKEN) {
    throw new Error('TELEGRAM_BOT_TOKEN이 설정되지 않았습니다.');
  }

  const res = UrlFetchApp.fetch(`https://api.telegram.org/bot${config.TELEGRAM_BOT_TOKEN}/getWebhookInfo`);
  const data = JSON.parse(res.getContentText());
  Logger.log(JSON.stringify(data, null, 2));

  const result = data.result || {};
  const msg = [
    '🔍 【현재 텔레그램 웹훅 등록 상태】',
    '',
    `• 등록된 URL: ${result.url || '(없음)'}`,
    `• 대기 중인 요청 수: ${result.pending_update_count || 0}`,
    `• 마지막 에러 일시: ${result.last_error_date ? Utilities.formatDate(new Date(result.last_error_date * 1000), 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss') : '없음'}`,
    `• 마지막 에러 내용: ${result.last_error_message || '없음'}`
  ].join('\n');

  if (config.MY_CHAT_ID) {
    try {
      sendTelegramMessage(config.MY_CHAT_ID, msg);
    } catch (e) { }
  }

  return msg;
}

/**
 * 정식 배포된 /exec 웹 앱 URL로 웹훅 등록 및 스크립트 속성 동기화
 */
function registerOfficialWebhook(optionalExecUrl) {
  const config = getConfig();
  let targetUrl = (optionalExecUrl || config.WEBAPP_URL || '').trim();

  // 만약 URL이 비어있다면 안내
  if (!targetUrl || targetUrl.endsWith('/dev')) {
    const errorMsg = '⚠️ 정식 /exec 웹 앱 URL이 필요합니다. Google Apps Script 우측 상단 [배포] ➔ [배포 관리]에서 정식 웹 앱 URL(/exec)을 복사해 주세요.';
    Logger.log(errorMsg);
    if (config.MY_CHAT_ID) {
      sendTelegramMessage(config.MY_CHAT_ID, errorMsg);
    }
    return errorMsg;
  }

  // 스크립트 속성에 정식 URL 영구 저장
  PropertiesService.getScriptProperties().setProperty('WEBAPP_URL', targetUrl);

  const setUrl = `https://api.telegram.org/bot${config.TELEGRAM_BOT_TOKEN}/setWebhook?url=${encodeURIComponent(targetUrl)}&drop_pending_updates=true`;
  const setRes = UrlFetchApp.fetch(setUrl, { muteHttpExceptions: true });
  const resultText = setRes.getContentText();

  const successNotice = [
    '✅ 【정식 웹훅 재등록 완료】',
    '',
    `• 등록 URL: ${targetUrl}`,
    `• 텔레그램 응답: ${resultText}`,
    '',
    '이제 텔레그램에서 명령어를 입력하시면 즉시 정상 응답합니다!'
  ].join('\n');

  Logger.log(successNotice);
  if (config.MY_CHAT_ID) {
    sendTelegramMessage(config.MY_CHAT_ID, successNotice);
  }

  return successNotice;
}

/**
 * 텔레그램 서버에 밀려있는 재전송 요청(Pending Updates)을 강제 초기화하여 무한 루프 즉시 중단
 */
function resetTelegramWebhook() {
  const config = getConfig();
  const webAppUrl = getWebAppUrl();

  if (!config.TELEGRAM_BOT_TOKEN) {
    throw new Error('TELEGRAM_BOT_TOKEN이 설정되지 않았습니다.');
  }

  // 1. 기존 웹훅 삭제 및 텔레그램 서버에 밀린 모든 대기 요청(Pending updates) 삭제
  const deleteUrl = `https://api.telegram.org/bot${config.TELEGRAM_BOT_TOKEN}/deleteWebhook?drop_pending_updates=true`;
  const delRes = UrlFetchApp.fetch(deleteUrl, { muteHttpExceptions: true });
  const delText = delRes.getContentText();
  Logger.log('1. deleteWebhook (drop_pending_updates=true) 결과: ' + delText);

  // 2. 새 웹훅 재등록 (/dev URL 차단 가드)
  let setText = '웹 앱 URL 감지 안 됨';
  if (webAppUrl && !webAppUrl.endsWith('/dev')) {
    const setUrl = `https://api.telegram.org/bot${config.TELEGRAM_BOT_TOKEN}/setWebhook?url=${encodeURIComponent(webAppUrl)}&drop_pending_updates=true`;
    const setRes = UrlFetchApp.fetch(setUrl, { muteHttpExceptions: true });
    setText = setRes.getContentText();
    Logger.log('2. setWebhook (새 웹훅 재등록) 결과: ' + setText);
  } else if (webAppUrl && webAppUrl.endsWith('/dev')) {
    setText = '⚠️ 주의: /dev URL은 비공개 주소이므로 텔레그램 웹훅으로 등록할 수 없습니다. [배포] ➔ [배포 관리]에서 정식 /exec URL을 확인해 주세요.';
  }

  const resultMsg = `🧹 【텔레그램 웹훅 큐 초기화 완료】\n\n• 삭제 결과: ${delText}\n• 재등록 결과: ${setText}`;
  Logger.log(resultMsg);

  if (config.MY_CHAT_ID) {
    try {
      sendTelegramMessage(config.MY_CHAT_ID, resultMsg);
    } catch (e) { }
  }

  return resultMsg;
}

/**
 * ============================================================================
 * [PART 9] WebApp 미니앱 브리핑 컨트롤 센터 백엔드 (doGet & google.script.run RPC)
 * ----------------------------------------------------------------------------
 * • doGet(e): 텔레그램 미니앱 또는 브라우저 접속 시 briefing_ui.html 서빙
 * • apiGetBriefingSettings(): 3종 브리핑 설정(상태, 다음시각, 스케줄) 일괄 조회
 * • apiToggleBriefing(category, enabled): 브리핑 ON/OFF 토글 및 연쇄 트리거 갱신
 * • apiSaveBriefingSchedules(category, schedules): 스케줄 추가/수정/삭제 후 저장 및 트리거 재예약
 * • apiSendBriefingNow(category): 오늘/내일/주간 브리핑 즉시 발송
 * ============================================================================
 */

/**
 * WebApp HTTP GET 진입점 (briefing_ui.html 서빙)
 */
function doGet(e) {
  return HtmlService.createHtmlOutputFromFile('briefing_ui')
    .setTitle('브리핑 봇')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no');
}

/**
 * 3종 브리핑 설정 전체 조회 (미니앱 초기 로딩용)
 */
function apiGetBriefingSettings() {
  const timeZone = 'Asia/Seoul';

  // 1. 오늘 브리핑
  const todayEnabled = isBriefingEnabled();
  const todaySchedules = getBriefingSchedules();
  let todayNextTime = '일시 중지됨 (OFF)';
  if (todayEnabled) {
    const target = calculateNextTargetDate(todaySchedules);
    todayNextTime = target ? Utilities.formatDate(target, timeZone, 'yyyy-MM-dd HH:mm (E)') : '시각 없음';
  }

  // 2. 내일 브리핑
  const tomorrowEnabled = isTomorrowBriefingEnabled();
  const tomorrowSchedules = getTomorrowBriefingSchedules();
  let tomorrowNextTime = '일시 중지됨 (OFF)';
  if (tomorrowEnabled) {
    const target = calculateNextTargetDate(tomorrowSchedules);
    tomorrowNextTime = target ? Utilities.formatDate(target, timeZone, 'yyyy-MM-dd HH:mm (E)') : '시각 없음';
  }

  // 3. 주간 브리핑
  const weeklyEnabled = isWeeklyBriefingEnabled();
  const weeklySchedules = getWeeklyBriefingSchedules();
  let weeklyNextTime = '일시 중지됨 (OFF)';
  if (weeklyEnabled) {
    const target = calculateNextTargetDate(weeklySchedules);
    weeklyNextTime = target ? Utilities.formatDate(target, timeZone, 'yyyy-MM-dd HH:mm (E)') : '시각 없음';
  }

  return {
    TODAY: {
      name: '오늘 브리핑',
      icon: '☀️',
      avatarClass: 'avatar-blue',
      enabled: todayEnabled,
      nextTime: todayNextTime,
      schedules: todaySchedules
    },
    TOMORROW: {
      name: '내일 브리핑',
      icon: '🌙',
      avatarClass: 'avatar-orange',
      enabled: tomorrowEnabled,
      nextTime: tomorrowNextTime,
      schedules: tomorrowSchedules
    },
    WEEKLY: {
      name: '주간 브리핑',
      icon: '📅',
      avatarClass: 'avatar-purple',
      enabled: weeklyEnabled,
      nextTime: weeklyNextTime,
      schedules: weeklySchedules
    },
    tasksSummary: getTasksSummaryData(),
    botProfilePhoto: getStoredBotAvatarData()
  };
}

/**
 * 브리핑 ON/OFF 토글
 */
function apiToggleBriefing(category, enabled) {
  let nextTimeStr = '';
  if (category === 'TOMORROW') {
    setTomorrowBriefingEnabled(enabled);
    nextTimeStr = scheduleNextTomorrowBriefingTrigger();
  } else if (category === 'WEEKLY') {
    setWeeklyBriefingEnabled(enabled);
    nextTimeStr = scheduleNextWeeklyBriefingTrigger();
  } else {
    setBriefingEnabled(enabled);
    nextTimeStr = scheduleNextBriefingTrigger();
  }

  return {
    success: true,
    category: category,
    enabled: enabled,
    nextTime: nextTimeStr
  };
}

/**
 * 브리핑 스케줄 저장 (추가, 수정, 삭제 반영 후 트리거 재예약)
 */
function apiSaveBriefingSchedules(category, schedules) {
  if (!Array.isArray(schedules)) {
    throw new Error('유효한 스케줄 배열이 아닙니다.');
  }

  // 시각 기준 오름차순 정렬
  schedules.sort((a, b) => (a.time || '').localeCompare(b.time || ''));

  let nextTimeStr = '';
  if (category === 'TOMORROW') {
    saveTomorrowBriefingSchedules(schedules);
    nextTimeStr = scheduleNextTomorrowBriefingTrigger();
  } else if (category === 'WEEKLY') {
    saveWeeklyBriefingSchedules(schedules);
    nextTimeStr = scheduleNextWeeklyBriefingTrigger();
  } else {
    saveBriefingSchedules(schedules);
    nextTimeStr = scheduleNextBriefingTrigger();
  }

  return {
    success: true,
    category: category,
    schedules: schedules,
    nextTime: nextTimeStr
  };
}

/**
 * 브리핑 즉시 발송
 */
function apiSendBriefingNow(category) {
  try {
    if (category === 'TOMORROW') {
      sendTomorrowBriefing();
      return '내일 브리핑이 성공적으로 발송되었습니다.';
    } else if (category === 'WEEKLY') {
      sendWeeklyBriefing();
      return '주간 브리핑이 성공적으로 발송되었습니다.';
    } else {
      sendMorningBriefing();
      return '오늘 브리핑이 성공적으로 발송되었습니다.';
    }
  } catch (err) {
    console.error(`즉시 브리핑 발송 실패 (${category}): ${err.message}`);
    throw new Error(`발송 실패: ${err.message}`);
  }
}

// ============================================================================
// [PART 9-2] Google Tasks 웹앱(UI) 전용 RPC API 핸들러
// ============================================================================

/**
 * 할 일 요약 통계 계산 헬퍼 (홈 화면 카드 서브타이틀용)
 */
function getTasksSummaryData() {
  try {
    if (typeof Tasks === 'undefined' || !Tasks.Tasks) {
      console.warn('Google Tasks 서비스가 활성화되지 않았습니다.');
      return { totalCount: 0, todayCount: 0, overdueCount: 0 };
    }
    const taskList = Tasks.Tasks.list('@default', { showCompleted: false });
    const items = taskList.items || [];
    const timeZone = 'Asia/Seoul';
    const todayYmd = Utilities.formatDate(new Date(), timeZone, 'yyyy-MM-dd');

    let todayCount = 0;
    let overdueCount = 0;

    items.forEach(t => {
      const dueStr = t.due ? t.due.substring(0, 10) : '';
      if (dueStr) {
        if (dueStr < todayYmd) {
          overdueCount++;
        } else if (dueStr === todayYmd) {
          todayCount++;
        }
      }
    });

    return {
      totalCount: items.length,
      todayCount: todayCount,
      overdueCount: overdueCount
    };
  } catch (e) {
    console.warn('getTasksSummaryData 오류:', e.message);
    return {
      totalCount: 0,
      todayCount: 0,
      overdueCount: 0
    };
  }
}

/**
 * 1. 전체 할 일 목록 및 상세 정보 조회 (미완료 전체 + 최근 완료 15건 꽉 채움 보장)
 */
function apiGetTasks() {
  try {
    if (typeof Tasks === 'undefined' || !Tasks.Tasks) {
      throw new Error('Google Tasks 서비스가 활성화되지 않았습니다. Apps Script 편집기 좌측 [서비스 (+)]에서 Tasks API를 추가해 주세요.');
    }
    const timeZone = 'Asia/Seoul';
    const today = new Date();
    const todayYmd = Utilities.formatDate(today, timeZone, 'yyyy-MM-dd');

    // 미완료 할 일 조회 (전체)
    const activeRes = Tasks.Tasks.list('@default', { showCompleted: false });
    const rawActive = activeRes.items || [];
    const sortedActive = sortTasksByDueDate(rawActive);

    let todayCount = 0;
    let overdueCount = 0;

    const activeTasks = sortedActive.map(t => {
      const dueStr = t.due ? t.due.substring(0, 10) : '';
      let badgeType = 'none';
      let badgeText = '';

      if (dueStr) {
        const formattedDotDate = dueStr.replace(/-/g, '.');
        if (dueStr < todayYmd) {
          badgeType = 'overdue';
          const dueD = new Date(`${dueStr}T00:00:00+09:00`);
          const todayD = new Date(`${todayYmd}T00:00:00+09:00`);
          const diffDays = Math.round((todayD.getTime() - dueD.getTime()) / (24 * 60 * 60 * 1000));
          badgeText = `⚠️ ${diffDays}일 지남`;
          overdueCount++;
        } else if (dueStr === todayYmd) {
          badgeType = 'today';
          badgeText = '마감: 오늘';
          todayCount++;
        } else {
          badgeType = 'future';
          const dueD = new Date(`${dueStr}T00:00:00+09:00`);
          const todayD = new Date(`${todayYmd}T00:00:00+09:00`);
          const diffDays = Math.round((dueD.getTime() - todayD.getTime()) / (24 * 60 * 60 * 1000));
          if (diffDays === 1) {
            badgeText = '마감: 내일';
          } else {
            badgeText = `마감: ${formattedDotDate}`;
          }
        }
      }

      return {
        id: t.id,
        title: t.title || '제목 없음',
        notes: t.notes || '',
        dueDate: dueStr,
        dueRaw: t.due || '',
        completed: false,
        status: t.status,
        badgeType: badgeType,
        badgeText: badgeText,
        updated: t.updated || ''
      };
    });

    // 최근 완료된 할 일 조회 (진행 중인 할 일 개수 버퍼를 두어 항상 최근 완료 15건 꽉 채움 보장)
    let completedTasks = [];
    let completedNextPageToken = null;
    let hasMoreCompleted = false;

    try {
      const activeCount = rawActive.length;
      // 미완료 할 일 개수 + 최소 20건을 버퍼로 두어 완료 항목 15건을 충분히 확보
      const requestLimit = Math.min(100, Math.max(30, activeCount + 20));
      const completedRes = Tasks.Tasks.list('@default', {
        showCompleted: true,
        showHidden: true,
        maxResults: requestLimit
      });

      completedNextPageToken = completedRes.nextPageToken || null;
      const rawCompleted = completedRes.items || [];
      const allCompleted = rawCompleted
        .filter(t => t.status === 'completed')
        .map(t => ({
          id: t.id,
          title: t.title || '제목 없음',
          notes: t.notes || '',
          dueDate: t.due ? t.due.substring(0, 10) : '',
          completed: true,
          status: 'completed',
          completedAt: t.completed || t.updated || ''
        }));

      // 정확히 상위 15건 슬라이스
      completedTasks = allCompleted.slice(0, 15);
      hasMoreCompleted = !!completedNextPageToken || allCompleted.length > 15;
    } catch (compErr) {
      console.warn('완료 항목 조회 건너뜀:', compErr.message);
    }

    return {
      success: true,
      summary: {
        totalCount: activeTasks.length,
        todayCount: todayCount,
        overdueCount: overdueCount,
        completedCount: completedTasks.length
      },
      activeTasks: activeTasks,
      completedTasks: completedTasks,
      completedNextPageToken: completedNextPageToken,
      hasMoreCompleted: hasMoreCompleted
    };
  } catch (err) {
    console.error('apiGetTasks 에러:', err);
    throw new Error(`할 일 목록 조회 실패: ${err.message}`);
  }
}

/**
 * 1-1. 이전 완료된 할 일 추가 조회 (페이징 / 더보기)
 */
function apiGetMoreCompletedTasks(pageToken) {
  try {
    if (typeof Tasks === 'undefined' || !Tasks.Tasks) {
      throw new Error('Google Tasks 서비스가 활성화되지 않았습니다.');
    }
    const opt = {
      showCompleted: true,
      showHidden: true,
      maxResults: 30
    };
    if (pageToken) {
      opt.pageToken = pageToken;
    }

    const res = Tasks.Tasks.list('@default', opt);
    const raw = res.items || [];
    const completed = raw
      .filter(t => t.status === 'completed')
      .map(t => ({
        id: t.id,
        title: t.title || '제목 없음',
        notes: t.notes || '',
        dueDate: t.due ? t.due.substring(0, 10) : '',
        completed: true,
        status: 'completed',
        completedAt: t.completed || t.updated || ''
      }))
      .slice(0, 15);

    return {
      success: true,
      completedTasks: completed,
      nextPageToken: res.nextPageToken || null,
      hasMore: !!res.nextPageToken
    };
  } catch (err) {
    console.error('apiGetMoreCompletedTasks 에러:', err);
    throw new Error(`완료 할 일 추가 조회 실패: ${err.message}`);
  }
}

/**
 * 2. 할 일 완료/미완료 토글 처리
 */
function apiToggleTaskStatus(taskId, isCompleted) {
  if (!taskId) throw new Error('할 일 ID가 필요합니다.');

  try {
    const patchPayload = {
      status: isCompleted ? 'completed' : 'needsAction'
    };
    if (!isCompleted) {
      patchPayload.completed = null;
    }

    const updated = Tasks.Tasks.patch(patchPayload, '@default', taskId);
    return {
      success: true,
      taskId: taskId,
      status: updated.status,
      isCompleted: updated.status === 'completed'
    };
  } catch (err) {
    console.error(`apiToggleTaskStatus 실패 (${taskId}):`, err);
    throw new Error(`상태 변경 실패: ${err.message}`);
  }
}

/**
 * 3. 새 할 일 생성
 */
function apiCreateTask(title, dueDate, notes) {
  if (!title || !title.trim()) {
    throw new Error('할 일 제목을 입력해 주세요.');
  }

  try {
    const cleanTitle = title.trim();
    const newTask = {
      title: cleanTitle,
      notes: notes ? notes.trim() : ''
    };

    if (dueDate && /^\d{4}-\d{2}-\d{2}$/.test(String(dueDate).trim())) {
      newTask.due = `${String(dueDate).trim()}T00:00:00.000Z`;
    }

    const created = Tasks.Tasks.insert(newTask, '@default');
    return {
      success: true,
      task: {
        id: created.id,
        title: created.title,
        notes: created.notes || '',
        dueDate: created.due ? created.due.substring(0, 10) : '',
        status: created.status
      }
    };
  } catch (err) {
    console.error('apiCreateTask 실패:', err);
    throw new Error(`할 일 등록 실패: ${err.message}`);
  }
}

/**
 * 4. 기존 할 일 수정
 */
function apiUpdateTask(taskId, title, dueDate, notes) {
  if (!taskId) throw new Error('할 일 ID가 필요합니다.');
  if (!title || !title.trim()) throw new Error('할 일 제목을 입력해 주세요.');

  try {
    const existing = Tasks.Tasks.get('@default', taskId);
    existing.title = title.trim();
    existing.notes = notes ? notes.trim() : '';

    if (dueDate && /^\d{4}-\d{2}-\d{2}$/.test(String(dueDate).trim())) {
      existing.due = `${String(dueDate).trim()}T00:00:00.000Z`;
    } else {
      existing.due = null;
    }

    const updated = Tasks.Tasks.update(existing, '@default', taskId);
    return {
      success: true,
      task: {
        id: updated.id,
        title: updated.title,
        notes: updated.notes || '',
        dueDate: updated.due ? updated.due.substring(0, 10) : '',
        status: updated.status
      }
    };
  } catch (err) {
    console.error(`apiUpdateTask 실패 (${taskId}):`, err);
    throw new Error(`할 일 수정 실패: ${err.message}`);
  }
}

/**
 * 5. 할 일 영구 삭제
 */
function apiDeleteTask(taskId) {
  if (!taskId) throw new Error('할 일 ID가 필요합니다.');

  try {
    Tasks.Tasks.remove('@default', taskId);
    return {
      success: true,
      taskId: taskId
    };
  } catch (err) {
    console.error(`apiDeleteTask 실패 (${taskId}):`, err);
    throw new Error(`할 일 삭제 실패: ${err.message}`);
  }
}

// ============================================================================
// [PART 9-1] 웹앱 스케줄 봇 프로필 아바타 수동 동기화 시스템
// ----------------------------------------------------------------------------
// • 텔레그램 서버의 봇 프로필 사진을 가져와 안전하게 Base64 Data URL로 인코딩
// • PropertiesService의 단일 속성 용량(9KB) 한계를 극복하기 위해 7KB 청크 분할 영구 저장
// • 클라이언트에 텔레그램 토큰이 노출되지 않도록 서버 측에서 안전하게 프록시 캐싱
// ============================================================================

const BOT_AVATAR_CHUNK_PREFIX = 'BOT_AVATAR_CHUNK_';
const BOT_AVATAR_CHUNK_COUNT_KEY = 'BOT_AVATAR_CHUNK_COUNT';
const BOT_AVATAR_UPDATED_KEY = 'BOT_AVATAR_UPDATED_AT';
const BOT_AVATAR_CHUNK_SIZE = 7000; // GAS Properties 안전 크기 (최대 9KB 중 7KB 단위 분할)

/**
 * 저장된 봇 프로필 아바타 Base64 Data URL 조회
 * @returns {string|null} Data URL ("data:image/jpeg;base64,..." 등) 또는 null
 */
function getStoredBotAvatarData() {
  try {
    const props = PropertiesService.getScriptProperties();
    const countStr = props.getProperty(BOT_AVATAR_CHUNK_COUNT_KEY);
    if (!countStr) {
      const single = props.getProperty('BOT_AVATAR_DATA_URL');
      return single || null;
    }
    const count = parseInt(countStr, 10);
    if (isNaN(count) || count <= 0) return null;

    let combined = '';
    for (let i = 0; i < count; i++) {
      const part = props.getProperty(BOT_AVATAR_CHUNK_PREFIX + i);
      if (part) combined += part;
    }
    // 기존에 application/octet-stream으로 잘못 저장되어 있던 청크도 브라우저 렌더링을 위해 data:image/jpeg로 자동 보정
    if (combined && combined.startsWith('data:application/octet-stream')) {
      combined = combined.replace('data:application/octet-stream', 'data:image/jpeg');
    }
    return combined || null;
  } catch (err) {
    console.error('getStoredBotAvatarData 실패:', err);
    return null;
  }
}

/**
 * 봇 프로필 아바타 Base64 Data URL을 청크 분할하여 ScriptProperties에 영구 저장
 * @param {string} dataUrl
 */
function saveStoredBotAvatarData(dataUrl) {
  if (!dataUrl) {
    clearStoredBotAvatarData();
    return;
  }

  const props = PropertiesService.getScriptProperties();

  // 기존 청크 키 초기화
  clearStoredBotAvatarData();

  const totalLength = dataUrl.length;
  const chunkCount = Math.ceil(totalLength / BOT_AVATAR_CHUNK_SIZE);
  const toSet = {};
  toSet[BOT_AVATAR_CHUNK_COUNT_KEY] = String(chunkCount);
  toSet[BOT_AVATAR_UPDATED_KEY] = new Date().toISOString();

  for (let i = 0; i < chunkCount; i++) {
    const start = i * BOT_AVATAR_CHUNK_SIZE;
    toSet[BOT_AVATAR_CHUNK_PREFIX + i] = dataUrl.substring(start, start + BOT_AVATAR_CHUNK_SIZE);
  }

  props.setProperties(toSet);
}

/**
 * 저장된 봇 프로필 아바타 데이터 완전 삭제
 */
function clearStoredBotAvatarData() {
  try {
    const props = PropertiesService.getScriptProperties();
    props.deleteProperty('BOT_AVATAR_DATA_URL');
    props.deleteProperty(BOT_AVATAR_CHUNK_COUNT_KEY);
    props.deleteProperty(BOT_AVATAR_UPDATED_KEY);
    // 최대 30개 청크까지 정리
    for (let i = 0; i < 30; i++) {
      props.deleteProperty(BOT_AVATAR_CHUNK_PREFIX + i);
    }
  } catch (err) {
    console.warn('clearStoredBotAvatarData 경고:', err);
  }
}

/**
 * 텔레그램 서버로부터 봇 프로필 사진 다운로드 후 영구 저장
 * @returns {{success: boolean, hasPhoto: boolean, message: string}}
 */
function syncBotProfilePhotoFromTelegram() {
  const config = getConfig();
  const botToken = config.TELEGRAM_BOT_TOKEN;
  if (!botToken) {
    return { success: false, hasPhoto: false, message: '텔레그램 봇 토큰(TELEGRAM_BOT_TOKEN)이 설정되어 있지 않습니다.' };
  }

  try {
    // 1. getMe 호출하여 봇 본인의 user id 획득
    const meRes = UrlFetchApp.fetch(`https://api.telegram.org/bot${botToken}/getMe`, { muteHttpExceptions: true });
    if (meRes.getResponseCode() !== 200) {
      return { success: false, hasPhoto: false, message: `봇 정보 조회 실패 (HTTP ${meRes.getResponseCode()})` };
    }
    const meData = JSON.parse(meRes.getContentText());
    if (!meData.ok || !meData.result || !meData.result.id) {
      return { success: false, hasPhoto: false, message: '봇 ID 확인에 실패했습니다.' };
    }
    const botUserId = meData.result.id;

    // 2. getUserProfilePhotos 호출하여 프로필 사진 목록 확인
    const photosRes = UrlFetchApp.fetch(`https://api.telegram.org/bot${botToken}/getUserProfilePhotos?user_id=${botUserId}&limit=1`, { muteHttpExceptions: true });
    if (photosRes.getResponseCode() !== 200) {
      return { success: false, hasPhoto: false, message: `프로필 사진 목록 조회 실패 (HTTP ${photosRes.getResponseCode()})` };
    }
    const photosData = JSON.parse(photosRes.getContentText());
    if (!photosData.ok || !photosData.result || photosData.result.total_count === 0 || !photosData.result.photos || photosData.result.photos.length === 0) {
      // 등록된 프로필 사진이 없음 -> 기존 아바타 삭제하여 시계 이모티콘 복원
      clearStoredBotAvatarData();
      return {
        success: true,
        hasPhoto: false,
        message: '텔레그램 봇에 등록된 프로필 사진이 없습니다. 웹앱 아바타가 기본 시계 이모티콘(⏰)으로 복원되었습니다.'
      };
    }

    // 3. 최신 프로필 사진의 적정 썸네일 해상도 선택 (160x160 또는 320x320)
    const photoSizes = photosData.result.photos[0]; // [ {file_id, width, height, file_size}, ... ]
    if (!photoSizes || photoSizes.length === 0) {
      clearStoredBotAvatarData();
      return { success: true, hasPhoto: false, message: '등록된 프로필 사진 항목이 비어있습니다.' };
    }

    // 웹앱 66x66 원형 아바타에 최적인 150~350px 썸네일 탐색
    let selectedPhoto = photoSizes[0];
    for (let i = 0; i < photoSizes.length; i++) {
      const p = photoSizes[i];
      if (p.width >= 150 && p.width <= 350) {
        selectedPhoto = p;
        break;
      }
    }

    // 4. getFile 호출하여 파일 다운로드 상대 경로 획득
    const fileRes = UrlFetchApp.fetch(`https://api.telegram.org/bot${botToken}/getFile?file_id=${selectedPhoto.file_id}`, { muteHttpExceptions: true });
    if (fileRes.getResponseCode() !== 200) {
      return { success: false, hasPhoto: false, message: `파일 정보 조회 실패 (HTTP ${fileRes.getResponseCode()})` };
    }
    const fileData = JSON.parse(fileRes.getContentText());
    if (!fileData.ok || !fileData.result || !fileData.result.file_path) {
      return { success: false, hasPhoto: false, message: '파일 다운로드 경로 확인에 실패했습니다.' };
    }

    const filePath = fileData.result.file_path;

    // 5. 텔레그램 파일 서버에서 바이너리 이미지 다운로드
    const downloadUrl = `https://api.telegram.org/file/bot${botToken}/${filePath}`;
    const imgRes = UrlFetchApp.fetch(downloadUrl, { muteHttpExceptions: true });
    if (imgRes.getResponseCode() !== 200) {
      return { success: false, hasPhoto: false, message: `이미지 다운로드 실패 (HTTP ${imgRes.getResponseCode()})` };
    }

    const blob = imgRes.getBlob();
    let contentType = blob.getContentType();
    // 텔레그램 파일 서버가 application/octet-stream을 반환하거나 비어있는 경우 파일 확장자 기반으로 image/jpeg 또는 image/png 확정
    if (!contentType || contentType === 'application/octet-stream') {
      contentType = (filePath && filePath.toLowerCase().endsWith('.png')) ? 'image/png' : 'image/jpeg';
    }
    const base64Str = Utilities.base64Encode(blob.getBytes());
    const dataUrl = `data:${contentType};base64,${base64Str}`;

    // 6. 스크립트 속성에 청크 분할 영구 저장
    saveStoredBotAvatarData(dataUrl);

    const sizeKb = (blob.getBytes().length / 1024).toFixed(1);
    return {
      success: true,
      hasPhoto: true,
      message: `스케줄 봇의 새 프로필 사진이 웹앱에 성공적으로 동기화되었습니다! (${selectedPhoto.width}x${selectedPhoto.height}px, ${sizeKb}KB)`
    };

  } catch (err) {
    console.error('syncBotProfilePhotoFromTelegram 실패:', err);
    return { success: false, hasPhoto: false, message: `동기화 처리 중 오류 발생: ${err.message}` };
  }
}

/**
 * [디버그 전용] 봇 프로필 아바타 저장 및 반환 상태 진단 함수
 * GAS 편집기 상단 드롭다운에서 선택 후 [실행]을 누르면 즉시 진단 로그를 확인하실 수 있습니다.
 */
function debugBotAvatarStatus() {
  Logger.log('=== [1] ScriptProperties 원본 청크 점검 ===');
  const props = PropertiesService.getScriptProperties();
  const chunkCount = props.getProperty(BOT_AVATAR_CHUNK_COUNT_KEY);
  const updatedAt = props.getProperty(BOT_AVATAR_UPDATED_KEY);
  Logger.log('• 청크 개수 (BOT_AVATAR_CHUNK_COUNT): ' + chunkCount);
  Logger.log('• 마지막 저장 시각: ' + updatedAt);

  if (chunkCount) {
    const count = parseInt(chunkCount, 10);
    for (let i = 0; i < count; i++) {
      const part = props.getProperty(BOT_AVATAR_CHUNK_PREFIX + i);
      Logger.log(`• 청크 [${i}] 존재: ${!!part}, 길이: ${part ? part.length : 0}자`);
    }
  }

  Logger.log('=== [2] getStoredBotAvatarData() 복원 점검 ===');
  const avatarData = getStoredBotAvatarData();
  if (avatarData) {
    Logger.log('• 복원 성공! 총 Data URL 길이: ' + avatarData.length + '자');
    Logger.log('• Data URL 헤더 (앞 40자): ' + avatarData.substring(0, 40));
    Logger.log('• data:image 로 정상 시작하는가?: ' + avatarData.startsWith('data:image'));
  } else {
    Logger.log('❌ 저장된 아바타 데이터가 없습니다 (null).');
  }

  Logger.log('=== [3] apiGetBriefingSettings() 반환 객체 점검 ===');
  const settings = apiGetBriefingSettings();
  Logger.log('• settings.botProfilePhoto 존재 여부: ' + (settings.botProfilePhoto ? 'YES (길이: ' + settings.botProfilePhoto.length + '자)' : 'NO (null)'));

  return {
    chunkCount: chunkCount,
    avatarLength: avatarData ? avatarData.length : 0,
    hasPhotoInSettings: !!(settings && settings.botProfilePhoto)
  };
}

/**
 * 웹앱 미니앱에서 봇 프로필 아바타 수동 동기화 요청 (RPC 진입점)
 * 웹앱 화면에서 아바타 터치 시 명령어 없이 즉시 백엔드 동기화 수행
 * @returns {{success: boolean, hasPhoto: boolean, message: string, photoDataUrl: string|null}}
 */
function apiSyncBotProfilePhoto() {
  try {
    const res = syncBotProfilePhotoFromTelegram();
    const photoDataUrl = res.hasPhoto ? getStoredBotAvatarData() : null;
    return {
      success: res.success,
      hasPhoto: res.hasPhoto,
      message: res.message,
      photoDataUrl: photoDataUrl
    };
  } catch (err) {
    console.error('apiSyncBotProfilePhoto 실패:', err);
    return {
      success: false,
      hasPhoto: false,
      message: '프로필 사진 동기화 실패: ' + err.message,
      photoDataUrl: null
    };
  }
}