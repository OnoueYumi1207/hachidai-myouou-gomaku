# 第32回八大明王護摩供 参加管理システム 解析メモ

解析日: 2026-07-29

## 概要

このリポジトリは、Cloudflare Workers + D1 で動く内部向け参加管理システム。

対象行事は `第32回八大明王護摩供` で、日程は次の通り。

- 前日: 2027年5月15日(土)
- 当日: 2027年5月16日(日)

アプリは単一 Worker と D1 を中心に構成されている。フロントエンドも `src/index.ts` 内で HTML/CSS/JavaScript を文字列として生成しており、外部フレームワークは使っていない。

## 技術構成

- Runtime: Cloudflare Workers
- Database: Cloudflare D1
- Language: TypeScript
- UI: Worker から返す単体 HTML
- Build/Dev tool: Wrangler
- Package manager: npm

主要設定:

- Worker entrypoint: `src/index.ts`
- D1 binding: `DB`
- D1 database name: `hachidai-gomaku-32`
- Wrangler config: `wrangler.jsonc`
- TypeScript config: `tsconfig.json`

`package.json` の scripts:

- `npm run dev`: `wrangler dev --local --persist-to .wrangler/state`
- `npm run db:apply`: ローカル D1 に migrations を適用
- `npm run typecheck`: `tsc --noEmit`

## ディレクトリ構成

```text
.
├── README.md
├── package.json
├── package-lock.json
├── tsconfig.json
├── wrangler.jsonc
├── migrations/
│   ├── 0001_initial.sql
│   └── 0017_staff_assignment_members.sql まで
└── src/
    ├── index.ts
    └── master.ts
```

## アプリ構造

`src/index.ts` が実質的な本体。

役割は大きく3つ。

- API handler
- D1 CRUD 処理
- フロントエンド HTML/CSS/JavaScript 生成

`src/master.ts` はマスターデータ。

- 行事名、日付
- 期間: `事前`, `前日`, `当日`, `事後`
- 部署グループ: `儀式関連`, `護摩壇まわり`, `運営`, `その他`
- 他聖院/伝道会リスト
- 部署一覧と下位選択肢

## 共通マスタ連携

このアプリは `osystem` の消費アプリとして、共通データの正本を `osystem-masters` に置く。

- 正本: `osystem-masters` の D1
- 現在利用できる共通マスタ: `fellowships`、`ceremonies`、`items`
- ID 方針: `id` は不変の同期・FK用キー、`code` は変更可能な業務コード
- 同期方式: 消費アプリが取得して自分の D1 へ保持する pull 型同期

フォーム表示のたびに `osystem-masters` へ HTTP リクエストする方式にはしない。通信失敗で参加入力が止まらず、参加者テーブルからローカル FK を維持できるよう、`hachidai` 側の D1 を同期キャッシュにする。

`osystem-masters` は `GET /api/fellowships` と `GET /api/master-meta` を提供する。`hachidai` は `MASTERS_API_URL` に設定した公開 API から `GET /api/fellowships` を取得し、`POST /api/master-sync` でローカル `denokai` を更新する。

service binding は対象 Worker が同一 Cloudflare アカウントにある場合だけ使える。そのため、テスト環境と本番環境で別アカウントを使う消費アプリは、正本である `https://osystem-masters.kusanaginoturugi.workers.dev` の読み取り API を HTTPS で取得する。同期先は各環境のローカル D1 なので、入力画面の可用性は維持される。

### 伝道会同期の設計

`denokai.id` はローカルで 1〜9 を使っており、`fellowships.id` と一致しない。既存の `participants.denokai_id` を共通マスタ ID で上書きしてはいけない。

同期時は次の形にする。

| hachidai 側 | 役割 |
| --- | --- |
| `denokai.id` | ローカル FK。既存参加者との参照を維持する |
| `denokai.master_fellowship_id` | `osystem-masters.fellowships.id`。UNIQUE にして同期キーにする |
| `denokai.code` | 共通マスタの可変コードのキャッシュ |
| `denokai.name` / `short_name` | 表示用のキャッシュ。`name` は既存画面との互換のため略称を保持する |
| `denokai.master_name` | 共通マスタの正式名称キャッシュ |
| `denokai.active` / `sort_order` | 表示・選択制御用のキャッシュ。並び順は共通マスタに同期する |

最初の同期では、現行9伝道会を共通マスタの `code` で対応付ける。例: 大江戸=`31303`、お台場=`31305`、羽田=`31304`、かながわ=`31407`、富士山=`32204`、駿天=`32205`、埼玉=`31101`、千葉=`31201`、山梨=`31901`。名称一致ではなく不変の共通マスタ ID を保存した後に、以後の同期を行う。

### 必要な API と同期順

`osystem-masters` 側で提供済みの API:

- `GET /api/fellowships`: `id`, `code`, `name`, `short_name`, `active`, `sort_order`, `updated_at`
- `GET /api/master-meta`: 各テーブルの最終更新日時

`hachidai` 側では手動の「マスタ同期」を管理操作として用意し、変更があれば `denokai` を upsert する。Cloudflare 上では service binding を優先し、別 Worker として公開する場合は読み取り専用 API を `fetch` する。認証導入前は同期 POST を一般利用者へ公開しない。

実施済みの移行:

1. `osystem-masters` に読み取り API を追加した。
2. `0015_master_fellowships_sync.sql` で `denokai` に同期用カラムを追加し、既存9件を共通マスタIDへ対応付けた。
3. hachidai に `MASTERS_API_URL` と同期エンドポイントを追加した。

次は同期APIを管理画面操作へ結び付けるか、認証導入後の管理操作として残すかを決める。動作を確認してから、鳴り護摩・スタッフ表の参加者割当を中間テーブルへ移す。

`ceremonies` と `items` は、このアプリにイベント実体・商品実体が導入される時点で連携する。現状はどちらも参照していない。

## 画面

Worker は次のパスで同じ HTML アプリを返す。

- `/`, `/entry`: 参加入力
- `/external-entry`: 参加入力（他聖院）
- `/denokai-list`: 伝道会別一覧
- `/all-denokai-list`: 全体一覧
- `/staff-list`: スタッフ表
- `/nari-goma-staff-list`: 鳴り護摩スタッフ表
- `/reception-list`: 受付名簿
- `/meal-list`: 食事一覧
- `/tea-list`, `/sendan-tea-list`: 仙丹茶一覧
- `/shuttle-list`: 送迎一覧
- `/aggregation`: 集計
- `/arrangements`: 手配・届け出
- `/report`: 報告書用

画面切り替えはクライアント側 JavaScript で行う。URL と `localStorage` に現在ページを保持している。

## API

`src/index.ts` の `fetch` handler で直接ルーティングしている。

主な API:

- `GET /api/master`
- `GET /api/master-sync/status`
- `POST /api/master-sync`
- `GET/POST /api/participants`
- `DELETE /api/participants/:id`
- `POST /api/participants/clear-undecided`
- `GET/POST /api/external-participation`
- `DELETE /api/external-participation/:id`
- `GET/POST /api/external-counts`
- `GET/POST /api/aggregation-entries`
- `GET/POST /api/department-leads`
- `GET/POST /api/nari-assignments`
- `GET/POST /api/staff-assignments`
- `GET/POST /api/arrangements`
- `POST /api/arrangement-details`

API は JSON を返す。認証、認可、CSRF 対策は現時点では入っていない。

## データモデル

D1 schema は `migrations/` にある。

主要テーブル:

- `denokai`
  - 内部伝道会のローカル同期キャッシュ。
  - `master_fellowship_id` で `osystem-masters.fellowships.id` と結びつく。ローカル `id` は既存参加者の FK として維持する。
- `participants`
  - 内部参加者。
  - `denokai_id`, `name`, `executive_committee` を持つ。
- `participant_period_entries`
  - 参加者ごとの期間別参加情報。
  - 前日/当日の食事、弁当数、仙丹茶数、宿泊、移動、送迎時間を持つ。
- `department_requests`
  - 参加者の部署希望。
  - 部署 key、下位選択、備考を持つ。
- `department_leads`
  - 部署ごとの責任者。
- `staff_assignments`
  - スタッフ表上の確定割当の補足メモ。旧 `names` 列は移行前データの保持用。
- `staff_assignment_members`
  - 確定した部署スタッフと参加者を `participant_id` で結ぶ中間テーブル。
- `nari_assignments`
  - 鳴り護摩の壇/役目別の補足メモ。旧 `names` 列は移行前データの保持用。
- `nari_assignment_members`
  - 鳴り護摩の壇/役目と参加者を `participant_id` で結ぶ中間テーブル。
- `external_participation`
  - 他聖院の参加人数、食事数、送迎数。
- `external_counts`
  - 弁当単価、報告書用数値などの key-value 数値保存。
- `external_texts`
  - 受取人などの key-value テキスト保存。
- `aggregation_entries`
  - 伝道会別の集計入力。
- `arrangements`
  - 手配・届け出の大項目。
- `arrangement_details`
  - 手配明細。道具、御神水など。
- `event_roles`
  - 実行委員長、副実行委員長などの表示用ロール。

## 主要業務フロー

### 内部参加者入力

`参加入力` 画面で伝道会、氏名、実行委員フラグ、期間別の参加情報、部署希望を保存する。

保存時の処理:

- 新規なら `participants` に insert
- 編集なら `participants` を update
- 編集時は既存の `participant_period_entries` と `department_requests` を削除して再作成
- 各期間ぶんの `participant_period_entries` を必ず作成
- 選択された部署希望を `department_requests` に保存

前日/当日は `スタッフ` と `参加のみ` のモードを持つ。`参加のみ` の場合は special department の `:参加のみ` として保存される。

### 他聖院参加入力

`external_participation` に人数ベースで保存する。内部参加者のような個人名・部署希望は持たない。

保持する値:

- 前日参加人数、昼食、夕食、送迎
- 当日参加人数、朝食、弁当、仙丹茶、送迎
- 前日/当日の送迎時刻

### スタッフ表

部署ごとの希望者を `department_requests` から集めて表示する。

手編集したスタッフ欄は `staff_assignments` に保存される。責任者欄は `department_leads` に保存される。

### 鳴り護摩スタッフ表

参加入力時の `鳴り護摩` 希望を元に、壇と役目で一覧化する。

画面上で手編集した結果は `nari_assignments` に保存される。保存後、`syncNariAssignmentsToRequests` が動き、該当参加者の `department_requests.option1/option2` に反映する。

注意点として、この同期は表示名文字列の `氏名（伝道会）` を含むかで判定している。名前の表記変更や同姓同名には弱い。

### 食事・仙丹茶・送迎・受付

内部参加者の `participant_period_entries` と、他聖院の `external_participation` を合算して各一覧を生成する。

- 食事一覧: 前日昼食、前日夕食、当日朝食、当日弁当
- 仙丹茶一覧: 伝道会別本数、受取人、金額
- 送迎一覧: 前日/当日の迎え・送りを時刻別に表示
- 受付名簿: 前日/当日の参加者を伝道会別に表示

### 集計

`aggregation_entries` を使って伝道会別の実績や目標を保存する。

特徴:

- `/aggregation?admin=1` のときは管理者モードとして全伝道会を編集可能
- 通常モードでは選択中の伝道会だけ入力可能
- 固定目標は壇数配分で自動割当
- 一部の目標は累計が入るとロックされる
- 入力値は前回値より小さくできないクライアント側制約がある

ただし、管理者モードは URL query だけで切り替わる。認証ではない。

現在の集計は、サーバー側が主に保存係、ブラウザ側が計算係になっている。

ブラウザ側で行っている主な処理:

- 固定目標の壇数配分
- 合計、残数、達成率の算出
- 入力欄のロック判定
- 「前回より少ない数を入れられない」制約
- 通常モード/管理者モードの表示切り替え

このため、API を直接叩いた場合にブラウザ側の制約を通らない可能性がある。改善方針としては、計算を一気に全部サーバーへ移すより、まず重要な制約をサーバー側にも持たせる。

優先してサーバー側に寄せる制約:

- 入力値を前回値より下げられない
- ロック済み目標は変更できない
- `denokai_id` と `item_key` が許可されたものか検証する
- `?admin=1` のような URL query を権限として信用しない

### 手配・届け出

`arrangements` と `arrangement_details` で注文や届け出を管理する。

初期データとして次が入る。

- 道具
- 壇木
- 土
- 御神水
- ペットボトル
- チラシ
- 明王札
- 警察
- 消防

`道具` と `御神水` は明細入力付き。他カテゴリは備考欄中心。

## 実装上の特徴

- Worker 単体で完結しており、デプロイ単位は軽い。
- フロントエンドは依存ライブラリなし。HTML/CSS/JavaScript がすべて `src/index.ts` に入っている。
- D1 へのアクセスは Worker binding `env.DB` を使っている。
- PDF は `env.BROWSER.quickAction("pdf", ...)` で生成し、`/api/pdf` からダウンロードする。Browser Run が失敗した場合は `window.print()` に戻る。
- 多くの表示はクライアント側で再集計している。
- `src/master.ts` の部署 key は `period:label` 形式。

## 今後の実装方針

### 認証・認可

最終的には authentik などで認証・認可を追加する。ただし現段階はテスト段階なので優先度は低め。

今すぐの改善では、認証が入っていなくても破綻しにくいように、API 側の validation とデータ整合性を優先する。

### 集計

集計画面の見た目や即時再計算は、当面クライアント側のままでよい。

ただし、保存時の正当性は Worker 側でも検証する。特に `saveAggregationEntries` で次を確認する。

- 保存対象の `denokai_id` が存在する
- `item_key` が既知の集計項目である
- 値が非負整数である
- 既存値より小さい値を拒否する
- ロック済み項目の変更を拒否する

### PDF 出力

`wrangler.jsonc` の `BROWSER` binding と `/api/pdf` を実装済み。画面の `PDF出力` は現在の画面パスだけを API に渡し、Worker が許可した一覧 URL を Browser Run で開いて A4 PDF を返す。`networkidle0` まで待機するため、SPA の一覧データ取得後に PDF 化される。

Browser Run の呼び出しに失敗した場合は、従来どおりブラウザの印刷ダイアログを開く。認証を導入した後は、Browser Run から一覧を開くための認証情報の渡し方を追加で設計する。

### 外部キー化

`id` がある対象を文字列値で参照している箇所は、すぐ migration せず、先に棚卸しと移行方針を固める。

優先して棚卸しする箇所:

- `external_participation.denokai_name`
  - 他聖院の伝道会名を文字列で保持している。
  - 将来的には他聖院/外部伝道会マスタを DB 化し、`external_denokai_id` で参照する候補。
- `event_roles.person_name`
  - 実行委員長などを名前文字列で保持している。
  - 内部参加者と結びつけるなら `participant_id` 化の候補。ただし外部人物や未登録者を扱う可能性があるなら別設計が必要。
- `nari_assignments.names`
  - 鳴り護摩スタッフ表を名前文字列で保持している。
  - `0016_nari_assignment_members.sql` で `nari_assignment_members` に移行済み。既存の文字列は `note` へコピーして保持する。
- `staff_assignments.names`
  - スタッフ表の手編集欄を名前文字列で保持している。
  - 自由入力を残すか、参加者選択式に寄せるかを先に決める。
- `department_key`
  - `src/master.ts` の部署 key を文字列参照している。
  - 部署マスタを DB 化するなら `department_id` 化の候補。

当面の進め方:

1. migration なしで、文字列同期や表示名生成を関数に閉じ込める。
2. どの文字列参照を FK 化するか、自由入力として残すかを決める。
3. 追加カラム方式か新テーブル方式かを決める。
4. 既存データの移行手順を決める。
5. 最後に D1 migration を追加する。

この順にすると、D1 migration 履歴を無駄に増やさずに済む。

#### 移行設計の決定

文字列列を機械的に FK に置き換えるのではなく、参照先と自由入力を分ける。

| 対象 | 移行方針 | 自由入力の扱い |
| --- | --- | --- |
| `nari_assignments.names` | `nari_assignment_members` で担当者を `participant_id` として保持する | `0016` で移行済み。参加者以外の補足は `note` に分離する |
| `staff_assignments.names` | `staff_assignment_members` で参加者の割当を `participant_id` として保持する | `0017` で移行済み。手編集の補足は `note` に分離する |
| `event_roles.person_name` | 参加者を割り当てる場合だけ nullable な `participant_id` を追加する | 未登録者は `person_name` を残す |
| `external_participation.denokai_name` | `osystem-masters.fellowships` を同期してから `external_fellowship_id` を追加する | 現時点ではマスタ連携が未実装なので文字列を維持する |
| `department_key` | `src/master.ts` を D1 の部署マスタへ移すタイミングで `department_id` 化する | 現在の stable key は内部識別子として維持する |

共通マスタ同期の基盤を整えた後、人物割当領域で最初に実施した migration は鳴り護摩の中間テーブルである。`names` の表示文字列から人を逆引きする同期を廃止し、同姓同名や表記揺れの問題を直接解消した。

`staff_assignments` は、未確定時に部署希望から候補を表示し、確定した割当を `staff_assignment_members` と `note` に保存する。外部聖院マスタと部署マスタはデータの運用主体を決めてから着手する。

### 実装済みの整合性対策

- 保存 API で伝道会、期間、部署、列挙値、非負数を検証する。
- 集計保存 API で許可済み `item_key`、伝道会、目標値、および既存値より減らさない制約を検証する。
- 表示・属性へ埋め込む参加者名や入力値をエスケープする。
- 部署 key の生成・判定・表示名取得を helper に集約する。
- 全体一覧など表中心の画面は、デスクトップでコンテンツ幅を制限せず表示する。
- 鳴り護摩の確定割当は `participant_id` を保存し、同期間に別の壇へ重複割当できないよう API で検証する。
- スタッフ表の確定割当は `participant_id` を保存し、未確定時は部署希望者を初期選択として表示する。

## 現時点の注意点

- 認証・認可は未実装。README にも authentik ログイン未実装とある。
- API には CSRF 対策がない。
- `readBody` と保存処理で `Record<string, any>` を多用しており、入力 schema は弱い。
- `Env` type は手書き。Wrangler の生成型は使っていない。
- `src/index.ts` が 2,512 行あり、API、HTML、CSS、クライアント JS が密結合している。
- HTML 文字列生成で `escapeText` が使われている箇所と、生値を直接差し込む箇所が混在している。XSS の観点で要監査。
- `saveParticipant` は編集時に期間 entry と部署希望を全削除して再作成する。単純でわかりやすいが、将来履歴や監査ログが必要になると弱い。
- `isAggregationAdmin()` は `?admin=1` 判定だけなので、管理者制御としては使えない。
- `department_requests.department_key` は master データとの外部キーではないので、部署名変更時に既存データとずれる可能性がある。
- `osystem-masters` は伝道会・更新日時の読み取り API を提供済み。`hachidai` 側の同期APIは未認証のため、公開運用前に管理操作の制御が必要。
- `id` を持つ実体やマスタがあるのに、文字列値で参照している箇所がある。例として `event_roles.person_name`、`external_participation.denokai_name`、鳴り護摩同期時の `氏名（伝道会）` 文字列判定など。値参照ではなく外部キーでつなぐ設計へ寄せるのが改善点。

## 検証結果

`npm install` 後に `npm run typecheck` を実行し、成功した。

ローカル D1 に migration を適用し、`/all-denokai-list` を確認した。

- 1920px 幅では一覧表が画面幅を使って表示される。
- 390px 幅では一覧表は横スクロールでき、既存のモバイル表示を維持している。
- `osystem-masters` と `hachidai` をローカル service binding で接続し、共通マスタから9伝道会を同期できることを確認した。
- 鳴り護摩の参加者割当を `participant_id` で保存し、APIとデスクトップ・モバイル画面で確認した。
- スタッフ表の割当を `participant_id` で保存する migration をローカルD1へ適用した。
- Cloudflare の検証環境で `0001` から `0017` までを適用した。
- 検証環境の `/api/pdf` で全体一覧を PDF 化し、`200 application/pdf`、A4 1ページ、156 KB の出力を目視確認した。
- 検証環境の service binding 経由で9伝道会の同期が `synced: 9` となることを確認した。

## 次に見るなら

優先度順に見るとよさそうな箇所。

1. 同期APIを管理画面操作へ結び付ける（認証導入後に限定する案を優先）
2. `src/index.ts` の分割
3. PDF の帳票ごとの横向き・余白・ヘッダー/フッター要件を詰める
4. 認証/認可の追加方針。最終的には必要だが、現段階はテスト中なので優先度は低め。

## 作業記録

- ブランチ: `docs/system-analysis-followups`
- 実施内容: システム分析・ERD、公開 API による共通伝道会マスタ同期、参加者 ID による鳴り護摩/スタッフ割当、一覧画面の横幅改善、Browser Run PDF 出力
- Cloudflare 検証環境で Hachidai と `osystem-masters` の連携を確認済み

## 引き継ぎ

次の優先作業は、共通マスタ同期の管理画面操作化と、`event_roles.person_name`・`external_participation.denokai_name` の ID/FK 化。認証導入後は、同期 API と PDF 出力を認証・認可の対象にする。
