# Тестовый YouTrack в Docker (`http://localhost:8080`)

## 1. Запуск контейнера
```powershell
docker compose -f docker-test/docker-compose.yml up -d
```
Подождите ~30–60 секунд, пока YouTrack запустится. Токен для мастера настройки можно посмотреть так:
```powershell
docker exec youtrack-test cat /opt/youtrack/conf/internal/services/configurationWizard/wizard_token.txt
```

## 2. Первичная настройка и Permanent Token
1. Откройте `http://localhost:8080` в браузере и пройдите мастер установки (создайте пользователя, например `admin`).
2. Зайдите в профиль пользователя → **Account Security** → **Tokens** → **New token** (scope: **YouTrack**).
3. Наполните YouTrack тестовыми проектами, задачами, списаниями времени и тегом `Pasha`:
```powershell
node docker-test/seed.mjs <ВАШ_PERMANENT_TOKEN>
```
Скрипт создаст проекты `Test Core` (`TCORE`) и `Test Mobile` (`TMOB`), 10 задач, списания за прошлый и текущий месяц и обновит `docker-test/teams.json` под ваш логин.

## 3. Проверка в расширении
1. Откройте `chrome://extensions`, включите режим разработчика и загрузите папку `YoutackPlugin-main` (или обновите расширение).
2. Откройте `http://localhost:8080` в браузере (чтобы вы были залогинены) и нажмите иконку расширения — откроется отчёт.
3. Нажмите **Обновить подключение** (если сессия не подхватилась сразу), выберите проекты `Test Core` и `Test Mobile` и нажмите **Загрузить**.
4. В блоке пресетов выберите `docker-test/teams.json` и `docker-test/config.json`, затем нажмите **Применить пресет и построить отчёт**.
5. В разделе **ЦДР** выберите проекты `Test Core` / `Test Mobile` и тег `Pasha` — отобразятся 4 помеченные задачи.

## 4. Возврат на продовый домен
В `youtrack-host.js` замените `YOUTRACK_ORIGIN` обратно на `https://youtrack-mapps.sovcombank.ru`, а при необходимости уберите `http://localhost:8080` из `manifest.json`.
Для остановки и удаления тестового контейнера с данными:
```powershell
docker compose -f docker-test/docker-compose.yml down -v
```
