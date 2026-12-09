# SMB Manager KDV

Веб-панель управления Samba SMB-сервером. Через интерфейс можно создавать пользователей, сетевые ресурсы и назначать права доступа.

## Архитектура

Проект публикуется **одним Docker-образом и запускается одним контейнером**:

- React/Vite — интерфейс, собирается на этапе Docker build;
- FastAPI — API и раздача собранного React-приложения;
- Samba — SMB-сервер.

Nginx и отдельный frontend-контейнер больше не используются.

## Возможности

- создание и удаление SMB-пользователей;
- изменение паролей пользователей;
- создание и удаление SMB-шар;
- права доступа RO (чтение) и RW (чтение/запись);
- гостевой доступ RO/RW;
- просмотр пользователей, ресурсов и прав доступа.

## Docker image

GitHub Actions собирает и публикует единый образ:

`ghcr.io/podpeedami/smb-managerkdv:latest`

Сборка запускается при push в ветку `main` или вручную через GitHub Actions.

## Установка

Клонировать репозиторий:

```bash
git clone https://github.com/Podpeedami/smb-managerKDV.git
cd smb-managerKDV
```

Создать файл окружения и задать надёжный токен:

```bash
cp .env.example .env
nano .env
```

Параметры `.env`:

| Переменная | Назначение | По умолчанию |
|---|---|---|
| `ADMIN_TOKEN` | Токен доступа к панели и API | обязательно задать |
| `SMB_SERVER_NAME` | Имя SMB-сервера | `SMB-SERVER` |
| `WEB_PORT` | HTTP-порт панели на хосте | `8080` |

Подготовить каталог данных и запустить:

```bash
mkdir -p /mnt/samba
docker compose pull
docker compose up -d
docker compose ps
```

Панель будет доступна по адресу:

`http://SERVER_IP:8080`

Если порт 8080 уже занят, укажите свободный порт в `.env`, например:

```dotenv
WEB_PORT=8081
```

Затем выполните:

```bash
docker compose up -d
```

## Порты

| Порт | Назначение |
|---|---|
| `8080/tcp` (или значение `WEB_PORT`) | Веб-панель и FastAPI |
| `445/tcp` | SMB |
| `139/tcp` | NetBIOS/SMB |

FastAPI доступен через тот же HTTP-порт, что и веб-интерфейс. Отдельно публиковать порт 8000 на хосте не требуется.

## Постоянные данные

Compose сохраняет существующую схему каталогов:

| Каталог хоста | Каталог контейнера | Назначение |
|---|---|---|
| `/mnt/samba` | `/srv/samba` | Файлы SMB-ресурсов |
| `./samba` | `/etc/samba` | Конфигурация Samba |
| `./samba-lib` | `/var/lib/samba` | Базы и служебные данные Samba |
| `./state` | `/state` | Состояние SMB Manager |

При переходе с предыдущей двухконтейнерной версии эти каталоги нужно оставить без изменений: в них находятся настройки, пользователи и данные. Перед обновлением рекомендуется сделать резервную копию каталогов `samba`, `samba-lib` и `state`.

## Управление

```bash
# Состояние контейнера
docker compose ps

# Логи
docker compose logs -f --tail=100

# Перезапуск
docker compose restart

# Обновление образа
docker compose pull
docker compose up -d

# Остановка
docker compose down
```

## Подключение SMB

В Windows:

```text
\\SERVER_IP\SHARE_NAME
```

Например:

```text
\\192.168.1.100\documents
```

## Переход с двух контейнеров на один

При первом переходе со старой схемы (сервисы `backend` и `frontend`) сначала остановите и удалите старые контейнеры:

```bash
docker compose down --remove-orphans
```

Команда не удаляет bind-mounted каталоги с данными. Не добавляйте флаг `-v`. Убедитесь, что в `.env` указан нужный HTTP-порт (например, `WEB_PORT=8081`, если 8080 занят), затем загрузите и запустите единый образ:

```bash
docker compose pull
docker compose up -d
docker compose ps
```

Во время перехода SMB и веб-панель будут кратковременно недоступны. Каталоги `/mnt/samba`, `./samba`, `./samba-lib` и `./state` остаются на месте.

## Обновление

После публикации новой версии образа на сервере:

```bash
docker compose pull
docker compose up -d
```

Сборка Docker на сервере не требуется — готовый образ загружается из GitHub Container Registry.

## Репозиторий

https://github.com/Podpeedami/smb-managerKDV
