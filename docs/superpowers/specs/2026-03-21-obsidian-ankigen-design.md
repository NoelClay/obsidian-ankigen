# obsidian-ankigen 설계 문서

## 개요

Obsidian에서 마크다운 노트를 LLM으로 분석하여 고품질 Anki 플래시카드를 자동 생성하는 Obsidian 플러그인 + Linux 인스톨러 프로젝트.

**핵심 가치:** 공부에만 집중할 수 있도록, 노트 작성 후 버튼 한 번으로 FSRS 기반 Anki 카드가 생성되는 자동화.

**접근 방식:** Obsidian 플러그인 신규 개발 (방식 A). 기존 obsidian-auto-anki, md2anki, obsidian-to-anki-plugin의 아키텍처를 참고하되 독자적으로 구현.

## 1. 전체 아키텍처

```
+-----------------------------------------------------------+
|                       Obsidian                            |
|                                                           |
|  [리본 버튼]    [커맨드 팔레트]    [파일 탐색기 우클릭]     |
|  (단일 노트)    (폴더/다중)       (폴더/파일)              |
|       |              |                 |                  |
|       +--------------+-----------------+                  |
|                      |                                    |
|               +------v-------+                            |
|               |   플러그인    |                            |
|               |              |                            |
|               | 1. 노트 수집  |                            |
|               | 2. 토큰 추정  |                            |
|               | 3. 전략 결정  | --> 한도 이내: 일괄         |
|               |              | --> 한도 초과: 개별+종합     |
|               | 4. 덱이름 생성|                            |
|               +------+-------+                            |
+----------------------|------------------------------------+
                       |
          +------------+------------+
          v                         v
+-----------------+    +------------------+
| CLIProxyAPI     |    | Anki-Connect     |
| localhost:8317  |    | localhost:8765   |
|                 |    |                  |
| POST /v1/chat/  |    | createDeck       |
| completions     |    | addNotes (배치)  |
+-----------------+    +------------------+
    (LLM 추론)            (카드 생성)
```

### 의존성

- **CLIProxyAPI** (localhost:8317): CLI-to-API 게이트웨이. Gemini CLI, Claude Code 등의 구독을 OpenAI 호환 REST API로 노출. Go 바이너리.
- **Anki-Connect** (localhost:8765): Anki 데스크톱 애드온(코드 2055492159). REST API로 카드 CRUD 제공.
- **Anki Desktop**: SRS 프로그램. snap/flatpak/apt 등 다양한 설치 방식 존재.
- **Obsidian**: 마크다운 기반 노트 앱. 플러그인은 TypeScript로 개발.

### 3가지 진입점

1. **리본 버튼** -- 현재 열린 노트 1개에서 카드 생성
2. **커맨드 팔레트** -- "폴더 전체 카드 생성" / "노트 다중 선택 카드 생성"
3. **파일 탐색기 우클릭** -- 선택한 폴더 또는 파일에서 바로 실행 (Obsidian API: `this.registerEvent(this.app.workspace.on('file-menu', ...))` 사용)

### 실행 흐름

1. 사용자가 진입점 중 하나를 통해 실행
2. 플러그인이 노트 내용 + 파일 경로를 수집
3. 파일 경로에서 덱 이름 자동 생성 (PARA prefix 제거)
4. 토큰량을 추정하여 전략 결정 (일괄 vs 개별+종합)
5. CLIProxyAPI에 2단계 프롬프트로 LLM 요청
6. LLM 응답(JSON)을 파싱하여 Basic/Cloze 카드 배열로 변환
7. Anki-Connect에 createDeck + addNotes 배치 요청
8. Notice로 결과 알림

## 2. LLM 프롬프트 전략

### 2단계 프롬프트 구조

대부분의 오픈소스 프로젝트(flashcard-inator, obsidian-auto-anki 등)가 "이 텍스트로 카드 만들어줘" 단일 프롬프트를 사용하여 피상적 카드를 생성하는 문제가 있음. 이를 해결하기 위해 분석과 생성을 분리.

#### Stage 1: 분석 프롬프트 (노트 구조 파악)

```
노트의 마크다운 구조를 분석하라:
- 헤딩 계층 (#, ##, ###)에서 핵심 개념 추출
- 질문 형태의 헤딩 식별 (파인만 기법 패턴)
- 개념 간 관계/인과/비교 식별
- 코드 블록, 수식, 도표 존재 여부 확인

출력: 구조화된 개념 맵 (JSON)
```

#### Stage 2: 카드 생성 프롬프트 (개념 맵 -> 카드)

```
개념 맵을 기반으로 Anki 카드를 생성하라.

규칙:
1. 최소 정보 원칙 -- 카드 하나에 사실 하나
2. 능동적 회상 유도 -- "~이란?" 보다 "~와 ~의 차이는?"
3. 카드 타입 자동 판단:
   - 정의/사실 -> Cloze
   - 관계/비교/인과 -> Basic
   - 절차/순서 -> Cloze (순서 빈칸)
4. 파인만 기법 헤딩이 있으면 그 질문을 Front로 직접 활용
5. 한국어 노트는 한국어 카드로

출력 JSON:
[{"type":"basic","front":"...","back":"...","tags":[...]},
 {"type":"cloze","text":"...{{c1::...}}...","extra":"...","tags":[...]}]
```

#### Anki 노트 타입 및 필드 매핑

| 카드 타입 | modelName (설정 가능) | 필드 매핑 |
|-----------|----------------------|-----------|
| Basic | "Basic" (기본값) | Front -> front, Back -> back |
| Cloze | "Cloze" (기본값) | Text -> text ({{c1::...}} 포함), Extra -> extra |

modelName은 Anki 로케일에 따라 다를 수 있으므로 설정으로 노출 (예: 한국어 Anki에서 "기본").
Pre-flight 단계에서 Anki-Connect의 `modelNames` 액션으로 존재 여부를 확인하고, 없으면 에러 메시지를 출력한다.

#### 태그 전략

LLM이 생성하는 content 태그 외에, 플러그인이 자동으로 다음 태그를 추가한다:

- `ankigen` -- 이 플러그인으로 생성된 카드 식별용
- `source::{파일명}` -- 출처 노트 추적 (예: `source::ch05`)
- LLM이 생성한 content 태그는 그대로 유지

#### Frontmatter 처리

- YAML frontmatter는 LLM에 전송하기 전에 **제거**한다 (카드 내용과 무관)
- 향후 `ankigen-skip: true` (이 노트 건너뛰기), `ankigen-deck: CustomDeck` (덱 오버라이드) 등 frontmatter 필드 지원 예정

#### Stage 1 -> Stage 2 데이터 흐름

2단계 프롬프트는 **2회의 별도 LLM API 호출**로 구현한다:

1. **1차 호출**: system(분석 프롬프트) + user(노트 마크다운) -> assistant(개념 맵 JSON)
2. **2차 호출**: system(카드 생성 프롬프트) + user(1차 응답의 개념 맵 JSON) -> assistant(카드 배열 JSON)

Stage 1의 JSON 응답은 Stage 2의 user 메시지로 그대로 전달된다. 이 방식은 multi-turn이 아닌 독립적 2회 호출이므로, 각 호출의 system 프롬프트를 역할에 맞게 최적화할 수 있다.

`prompt-builder`는 세 종류의 ChatMessage[]를 생성한다:
- `buildAnalysisMessages(notes: NoteInput[]): ChatMessage[]` -> Stage 1용
- `buildGenerationMessages(conceptMap: string): ChatMessage[]` -> Stage 2용
- `buildCrossLinkMessages(allConceptMaps: string[]): ChatMessage[]` -> 종합 연결 카드용

#### Stage 1 개념 맵 JSON 스키마

Stage 1의 출력은 다음 스키마를 따른다 (Zod로 검증):

```typescript
interface ConceptMap {
  title: string;              // 노트 제목 또는 주제
  concepts: Array<{
    name: string;             // 개념명 (예: "클럭 신호")
    type: "definition" | "relationship" | "causal" | "procedure";
    keywords: string[];       // 관련 키워드
    relatedTo?: string[];     // 연결된 다른 개념명
  }>;
  feynmanQuestions: string[]; // 파인만 기법 헤딩에서 추출된 질문들
  hasCode: boolean;
  hasFormulas: boolean;
}
```

Stage 1 응답이 이 스키마에 맞지 않으면 1회 자동 재요청한다. 재요청에도 실패하면 Stage 1을 건너뛰고 노트 원문을 Stage 2에 직접 전달하는 **폴백 단일 단계 모드**로 전환한다.

`llm-client`는 Stage 1 호출 후 응답을 반환하고, `main.ts`의 파이프라인이 이를 Stage 2에 전달한다.

#### 2단계 프롬프트와 토큰 전략의 관계

2단계 프롬프트와 일괄/개별+종합 전략은 **직교하는 개념**이다:

- **2단계 프롬프트**: 단일 요청을 분석+생성으로 분리 (항상 적용)
- **일괄/개별+종합**: 여러 노트를 한 번에 보낼지 나눠서 보낼지 (다중 노트 시 적용)

즉, 폴더 모드에서 일괄 전략이면: Stage 1(전체 노트 분석) -> Stage 2(전체 카드 생성).
개별+종합 전략이면: 노트별로 Stage 1->2 반복 후, 마지막에 종합 연결 카드 요청.

#### 종합 모드 추가 프롬프트 (폴더/다중 선택 시)

```
개별 챕터 카드 외에, 다음 유형의 연결 카드를 추가 생성하라:
- 챕터 간 개념 비교 ("클럭 속도 vs 코어 수의 성능 관계는?")
- 상위 개념 요약 ("CPU 성능 향상의 3가지 방법은?")
- 인과 체인 ("왜 클럭 속도를 무한정 올릴 수 없는가? -> 그래서 어떤 대안이?")
```

### 카드 타입 자동 판단 기준

| 내용 유형 | 카드 타입 | 예시 |
|-----------|-----------|------|
| 정의/사실 | Cloze | "클럭 신호는 {{c1::고주파 전기 펄스}}이다" |
| 관계/비교 | Basic | Front: "클럭 속도와 멀티코어의 관계는?" / Back: "..." |
| 인과 | Basic | Front: "왜 클럭 속도를 무한정 올릴 수 없는가?" / Back: "..." |
| 절차/순서 | Cloze | "CPU 파이프라인: {{c1::IF}} -> {{c2::ID}} -> {{c3::EX}} -> {{c4::WB}}" |

### 토큰 전략 자동 결정

- 한글 약 1.5자/토큰으로 추정
- 설정의 maxContextTokens (기본 100,000) 이내 -> 일괄 전송
- 초과 -> 노트별 개별 요청 후 전체 요약으로 연결 카드 추가 요청

## 3. 플러그인 내부 모듈 구조

```
plugin/
  manifest.json              -- 플러그인 메타데이터
  main.ts                    -- 진입점: onload, 리본/커맨드 등록
  src/
    settings.ts              -- 설정 탭 (API 엔드포인트, 모델, 덱 규칙)
    collector.ts             -- 노트 수집기 (단일/폴더/다중 선택)
    deck-mapper.ts           -- 파일 경로 -> 덱 이름 변환
    token-estimator.ts       -- 토큰량 추정 + 전략 결정 (일괄/개별+종합)
    llm-client.ts            -- CLIProxyAPI 통신 (OpenAI 호환 요청)
    prompt-builder.ts        -- Stage 1/2/종합 프롬프트 조립
    card-parser.ts           -- LLM JSON 응답 -> AnkiConnectNote 형식 변환
    anki-client.ts           -- AnkiConnect 통신 (createDeck, addNotes, multi)
    types.ts                 -- 공통 타입 정의
  styles.css                 -- 최소한의 스타일
  package.json
  tsconfig.json
  esbuild.config.mjs         -- 빌드 설정
```

### 모듈 책임 매트릭스

| 모듈 | 입력 | 출력 | 핵심 책임 |
|------|------|------|-----------|
| collector | 사용자 동작 (버튼/커맨드) | NoteInput[] (경로+내용) | 파일 읽기, 폴더 스캔, 다중 선택 모달 |
| deck-mapper | 파일 경로 | 덱 이름 문자열 | PARA prefix 제거, :: 계층 변환 |
| token-estimator | NoteInput[] | Strategy (일괄/개별+종합) | 글자수 -> 토큰 추정, 모델 한도 비교 |
| prompt-builder | NoteInput[] + Strategy + Stage1Response? | ChatMessage[] | Stage 1/2 프롬프트 조립, 종합 프롬프트 추가 |
| llm-client | ChatMessage[] | LLM 응답 문자열 | Obsidian requestUrl로 CLIProxyAPI 호출 (CORS 우회 필수) |
| card-parser | LLM 응답 JSON | AnkiConnectNote[] | JSON 파싱, Basic/Cloze 분기, 태그 부여 |
| anki-client | AnkiConnectNote[] + 덱 이름 | 결과 (성공/실패 수) | 배치 multi 요청 |

### 실행 파이프라인

```
main.ts: 버튼 클릭
  -> collector: 노트 수집
  -> deck-mapper: 덱 이름 결정
  -> token-estimator: 전략 결정
  -> [일괄 전략]
       -> prompt-builder.buildAnalysisMessages(notes)
       -> llm-client: Stage 1 호출 -> 개념 맵 JSON
       -> prompt-builder.buildGenerationMessages(conceptMap)
       -> llm-client: Stage 2 호출 -> 카드 배열 JSON
  -> [개별+종합 전략]
       -> 노트별 반복:
            -> prompt-builder.buildAnalysisMessages([note])
            -> llm-client: Stage 1 -> 개념 맵
            -> prompt-builder.buildGenerationMessages(conceptMap)
            -> llm-client: Stage 2 -> 카드 배열
            -> (취소 플래그 확인 -- 취소 시 중단, 이미 생성된 카드는 Anki에 전송)
       -> prompt-builder.buildCrossLinkMessages(allConceptMaps)
       -> llm-client: 종합 연결 카드 요청
  -> card-parser: 응답 파싱 (Zod 스키마 검증)
  -> anki-client: Anki에 카드 전송 (취소 불가 -- 배치 전송은 수 초 내 완료)
  -> Notice: "완료! 15장 카드 생성"
```

## 4. 설정 구조

```typescript
interface AnkiGenSettings {
  // LLM 설정
  llmEndpoint: string;        // 기본값: "http://localhost:8317/v1/chat/completions"
  llmApiKey: string;          // 기본값: "local-key"
  llmModel: string;           // 기본값: "" (CLIProxyAPI가 라우팅)
  llmTemperature: number;     // 기본값: 0.3
  maxContextTokens: number;   // 기본값: 100000

  // Anki 설정
  ankiConnectUrl: string;     // 기본값: "http://127.0.0.1:8765"

  // 덱 매핑 설정
  stripPrefixes: string[];    // 기본값: ["00-Inbox","10-Projects","20-Areas","30-Resources","40-Archives"]
  deckPrefix: string;         // 기본값: ""

  // 프롬프트 설정
  customSystemPrompt: string; // 기본값: "" (비어있으면 내장 프롬프트 사용)
  generateCrossLinks: boolean;// 기본값: true

  // 고급 설정
  llmTimeout: number;         // 기본값: 90000 (90초, LLM 프록시 경유 시 충분한 여유)
  debugMode: boolean;         // 기본값: false (true면 콘솔에 프롬프트/응답 로깅)
  basicModelName: string;     // 기본값: "Basic" (Anki 노트 타입명, 로케일별로 다를 수 있음)
  clozeModelName: string;     // 기본값: "Cloze" (Anki 노트 타입명)
}
```

### 설정 기본값 근거

- **llmTemperature 0.3**: 카드 생성은 정확한 정보 추출이므로 낮은 temperature. 0.7(obsidian-auto-anki 기본값)은 할루시네이션 위험.
- **maxContextTokens 100,000**: 모델 컨텍스트의 약 50%. 나머지 50%는 프롬프트 + 응답용.
- **llmApiKey "local-key"**: 사용자의 CLIProxyAPI config.yaml에 설정된 키와 일치.
- **llmTimeout 90,000ms**: CLIProxyAPI가 Gemini/Claude로 프록시하므로 30초는 부족. 90초면 대부분의 복잡한 구조화 출력 요청에 충분.
- **basicModelName/clozeModelName**: Anki 노트 타입명은 로케일에 따라 다를 수 있음 (한국어 Anki에서 "기본" 등). 설정으로 노출하여 호환성 확보.
- **debugMode**: LLM 프롬프트 엔지니어링이 반복적이므로, 프롬프트/응답/타이밍을 Obsidian 개발자 콘솔에 로깅하여 디버깅 지원.

## 5. 에러 처리 및 사용자 피드백

### Pre-flight Check (실행 전 검증)

버튼 클릭 시 카드 생성 전에 연결 상태 확인:

1. Anki-Connect 응답 확인 -> 실패: "Anki가 실행 중이 아니거나 Anki-Connect 애드온이 설치되지 않았습니다"
2. CLIProxyAPI 응답 확인 -> 실패: "LLM 서버(localhost:8317)에 연결할 수 없습니다"
3. 현재 노트 존재 확인 -> 실패: "열린 노트가 없습니다"

### 단계별 Notice 피드백

```
[버튼 클릭]
  -> "노트 수집 중... (3개 파일)"
  -> "LLM에 분석 요청 중..."
  -> "카드 생성 중... (Stage 2)"
  -> "Anki에 전송 중... (18장)"
  -> "완료! 18장 카드 생성 -> ComputerScience::OS"
```

### 취소 메커니즘

개별+종합 전략에서 노트가 많으면(예: 30개) 수분이 걸릴 수 있다. 진행 중 취소를 지원한다:

- 진행 상황을 Notice 대신 **Modal**로 표시 (진행 바 + "취소" 버튼)
- 취소 시 이미 생성된 카드는 Anki에 전송하고, 나머지는 중단
- 취소 플래그를 각 LLM 호출 루프 사이에서 확인

단일 노트 모드나 일괄 전략(LLM 1-2회 호출)에서는 Notice만 사용 (취소 불필요).

### 에러 복구 전략

| 상황 | 처리 |
|------|------|
| LLM JSON 파싱 실패 | 응답에서 json 블록 추출 시도 -> 실패 시 1회 자동 재요청 |
| LLM 응답 스키마 불일치 | Zod 스키마로 검증, 부분 유효한 카드는 유효한 것만 수집하고 드롭된 수 리포트 |
| Anki 중복 카드 | allowDuplicate: false로 자동 스킵, 스킵 수 리포트. 한계: 동일 노트 재실행 시 LLM이 표현을 바꾸면 중복 감지 불가 -- v0.2에서 sourceFile 태그 기반 중복 방지 예정 |
| Anki 노트 타입 미존재 | Pre-flight에서 modelNames 조회, 설정된 Basic/Cloze 모델이 없으면 에러 메시지와 함께 중단 |
| LLM 타임아웃 | 설정의 llmTimeout(기본 90초) 초과 시 Notice 알림 |
| 노트 내용 비어있음 | "노트에 내용이 없습니다" Notice 후 종료 |

## 6. 인스톨러 (install.sh)

### 설치 대상

| 의존성 | 역할 | 설치 방법 |
|--------|------|-----------|
| Anki Desktop | SRS 프로그램 | snap/apt/flatpak |
| Anki-Connect 애드온 | Anki에 REST API 노출 | 애드온 코드 2055492159 |
| CLIProxyAPI | LLM 프록시 서버 | GitHub Releases 바이너리 |
| 이 플러그인 | Obsidian 플러그인 | .obsidian/plugins/에 복사 |

### Anki 설치 방식별 경로 감지

```bash
# 감지 순서 (우선순위)
snap list anki-desktop       -> ~/snap/anki-desktop/common/addons21/
flatpak list | grep anki     -> ~/.var/app/net.ankiweb.Anki/data/Anki2/addons21/
dpkg -l | grep anki          -> ~/.local/share/Anki2/addons21/
which anki                   -> ~/.local/share/Anki2/addons21/ (pip/manual 설치)
```

### Obsidian vault 감지

```bash
find ~/ -name ".obsidian" -maxdepth 4  -> 후보 목록 제시 -> 사용자 선택
```

### CLIProxyAPI 감지 및 설치

```bash
which cli-proxy-api || find ~/.local/bin -name "cli-proxy-api"
# 없으면:
arch=$(uname -m)  # x86_64 -> amd64, aarch64 -> arm64 매핑
# GitHub Releases에서 아키텍처에 맞는 바이너리 다운로드 -> ~/.local/bin/에 설치
```

### CLIProxyAPI 자동 실행 (systemd user service)

```ini
# ~/.config/systemd/user/cli-proxy-api.service
[Unit]
Description=CLIProxyAPI LLM Proxy
After=network.target

[Service]
ExecStart=%h/.local/bin/cli-proxy-api
WorkingDirectory=%h/.cli-proxy-api
Restart=on-failure

[Install]
WantedBy=default.target
```

인스톨러가 선택적으로 systemd 유저 서비스를 등록하여 로그인 시 자동 시작.

### 인스톨러 실행 흐름

```
$ ./install.sh

[1/4] Anki Desktop 확인...
  -> 설치 방식 감지 (snap/flatpak/apt/manual)
  -> addons21 경로 결정
  -> 이미 설치됨 ✓ / 미설치 -> 설치 진행

[2/4] Anki-Connect 애드온 확인...
  -> {addons21_path}/2055492159 존재 확인
  -> 없으면 -> AnkiConnect GitHub 소스를 addons21/2055492159/에 다운로드
  -> Anki 재시작 필요 안내 출력

[3/4] CLIProxyAPI 확인...
  -> 바이너리 존재 확인
  -> config.yaml 존재 확인
  -> 없으면 -> GitHub Releases에서 다운로드
  -> systemd 서비스 등록 여부 질문

[4/4] Obsidian 플러그인 설치...
  -> vault 후보 검색 -> 사용자 선택
  -> .obsidian/plugins/obsidian-ankigen/ 에 빌드 결과물 복사

설치 완료 안내 출력
```

## 7. v0.1.0 범위

### 포함

- 단일 노트 카드 생성 (리본 버튼)
- 폴더 전체 카드 생성 (커맨드 팔레트)
- 다중 노트 선택 카드 생성 (커맨드 팔레트)
- 자동 토큰 추정 + 전략 결정 (일괄/개별+종합)
- Basic/Cloze 자동 판단
- 2단계 프롬프트 (분석 -> 생성)
- 종합 모드 연결 카드
- 파일 경로 -> 덱 자동 매핑 (PARA prefix 제거)
- Pre-flight 연결 검증
- 설정 탭
- install.sh (Linux, snap/flatpak/apt 감지)

### 미포함 (향후 버전)

- macOS/Windows 인스톨러
- Obsidian Mobile (localhost 서비스 의존으로 데스크톱 전용)
- 카드 미리보기/수정 UI
- Anki 기존 카드 업데이트 (현재는 신규 생성만)
- sourceFile 필드 기반 중복 카드 감지 (동일 노트 재실행 시)
- 프롬프트 프리셋 (과목별)
- FSRS 파라미터 자동 조정
- frontmatter 기반 ankigen-skip / ankigen-deck 오버라이드

## 8. 참고 프로젝트

| 프로젝트 | 참고 포인트 |
|----------|-------------|
| obsidian-to-anki-plugin (Pseudonium, 1900 stars) | Anki-Connect 배치 multi 요청, 리본 아이콘 등록, 파일 매니저 구조 |
| obsidian-auto-anki (ad2969, 54 stars) | OpenAI 호출 -> 모달 미리보기 -> AnkiConnect 파이프라인 |
| md2anki (lucagrippa, 89 stars) | Basic/Reversible/Cloze 자동 판단 Zod 스키마, 구조화된 출력 |
| obsidian-quiz-generator (ECuiDev, 171 stars) | 다중 LLM 프로바이더 지원, 동적 시스템 프롬프트 |
| flashcard-inator (francescopeluso, 12 stars) | 로컬 LLM(Ollama) 전용, 언어 자동 감지, 청크 분할 |
| AnkiAIUtils (thiswillbeyourgithub, 841 stars) | 시맨틱 프롬프트 필터링, few-shot 데이터셋 기반 프롬프트 |
| CLIProxyAPI (router-for-me, 18681 stars) | OpenAI 호환 /v1/chat/completions 엔드포인트 |
