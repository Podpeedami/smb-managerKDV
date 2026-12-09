# SMB Manager KDV

Веб-панель управления Samba SMB-сервером. Через интерфейс можно создавать пользователей, сетевые ресурсы и назначать права доступа.

## Архитектура

Проект публикуется **одним Docker-образом и запускается одним контейнером**:

- React/Vite — интерфейс, собирается на этапе Docker build;
- FastAPI — API и раздача собранного React-приложения;
- Samba — SMB-сервер.

Nginx и отдельный frontend-контейнер не требуются.

## Возможности

- создание и удаление SMB-пользователей;
- изменение паролей пользователей;
- создание и удаление SMB-шар;
- права доступа RO (чтение) и RW (чтение/запись) через POSIX ACL;
- рекурсивное применение прав к существующим файлам и подпапкам;
- ACL по умолчанию для наследования прав новыми файлами и папками;
- гостевой доступ RO/RW;
- просмотр пользователей, ресурсов и назначенных прав;
- просмотр фактических ACL файловой системы, включая рекурсивный просмотр.

## Несколько хранилищ для SMB-папок

По умолчанию SMB Manager использует `/srv/samba`. Дополнительные каталоги можно подключить к контейнеру отдельными bind mounts и перечислить в переменной `ADDITIONAL_DATA_ROOTS` (разделитель — двоеточие).

Пример для дополнительного хранилища `/srv/test`:

1. Убедитесь, что `/srv/test` уже смонтирован на Docker-хосте и доступен для записи.
2. Добавьте в Compose переменную окружения и bind mount:

```yaml
environment:
  SMB_SERVER_NAME: den
  ADDITIONAL_DATA_ROOTS: /srv/test

volumes:
  - /mnt/samba:/srv/samba
  - /srv/test:/srv/test
  - ./samba:/etc/samba
  - ./samba-lib:/var/lib/samba
  - ./state:/state
```

3. Пересоздайте контейнер. В форме создания SMB-папки появится выбор между основным и дополнительным хранилищем.

Дополнительное хранилище отображается в интерфейсе только если каталог существует и является точкой монтирования внутри контейнера. Если mount отсутствует, создать на нём SMB-папку нельзя. API принимает только идентификаторы хранилищ, объявленные через `ADDITIONAL_DATA_ROOTS`; произвольные пути за пределами выбранного корня отклоняются. Удаление SMB-ресурса удаляет только его конфигурацию Samba и не удаляет файлы.

Для нескольких дополнительных хранилищ укажите пути через двоеточие, например: `/srv/test:/srv/archive`, и добавьте для каждого отдельный bind mount.
## Docker image

GitHub Actions собирает и публикует единый образ:

`ghcr.io/podpeedami/smb-managerkdv:latest`

Сборка запускается при push в ветку `main` или вручную через GitHub Actions.

## Установка через Docker Compose

### 1. Подготовка каталогов

Создайте каталог проекта и перейдите в него:

```bash
mkdir -p /opt/compose-projects/smb
cd /opt/compose-projects/smb
```

Создайте каталоги постоянных данных:

```bash
mkdir -p /mnt/samba
mkdir -p samba samba-lib state
```

### 2. Файл окружения

Создайте файл `.env`:

```dotenv
ADMIN_TOKEN=replace-with-a-long-random-secret
SMB_SERVER_NAME=den
```

Задайте собственный длинный случайный токен. Не публикуйте `.env`, не добавляйте его в Git и не передавайте токен третьим лицам.

Сгенерировать токен можно командой:

```bash
openssl rand -hex 32
```

Скопируйте полученное значение в `ADMIN_TOKEN`.

### 3. Файл compose.yaml

Создайте `compose.yaml`:

```yaml
services:
  smb-manager:
    image: ghcr.io/podpeedami/smb-managerkdv:latest
    container_name: smb-manager
    restart: unless-stopped

    environment:
      ADMIN_TOKEN: ${ADMIN_TOKEN}
      SMB_SERVER_NAME: ${SMB_SERVER_NAME:-SMB-SERVER}

    volumes:
      - /mnt/samba:/srv/samba
      - ./samba:/etc/samba
      - ./samba-lib:/var/lib/samba
      - ./state:/state

    ports:
      - "8082:8000"
      - "445:445"
      - "139:139"
```

Если порт `8082` занят, измените левую часть записи `8082:8000` на свободный порт, например `8083:8000`.

### 4. Запуск

Проверьте конфигурацию и загрузите образ:

```bash
docker compose config -q
docker compose pull
docker compose up -d
```

Проверьте состояние:

```bash
docker compose ps
docker compose logs --tail=100 smb-manager
```

Проверка API health:

```bash
curl -fsS http://127.0.0.1:8082/health
```

Ожидаемый ответ:

```json
{"status":"ok"}
```

Веб-панель будет доступна по адресу:

`http://SERVER_IP:8082`

Замените `SERVER_IP` на IP-адрес Docker-сервера.

## Порты

| Порт | Назначение |
|---|---|
| `8082/tcp` | Веб-панель и API |
| `445/tcp` | SMB |
| `139/tcp` | NetBIOS/SMB |

FastAPI доступен через тот же HTTP-порт, что и веб-интерфейс. Отдельно публиковать порт 8000 на хосте не требуется.

## Постоянные данные

Compose сохраняет данные в каталогах хоста:

| Каталог хоста | Каталог контейнера | Назначение |
|---|---|---|
| `/mnt/samba` | `/srv/samba` | Файлы SMB-ресурсов |
| `./samba` | `/etc/samba` | Конфигурация Samba |
| `./samba-lib` | `/var/lib/samba` | Базы и служебные данные Samba |
| `./state` | `/state` | Состояние SMB Manager |

**Не удаляйте эти каталоги при обновлении или пересоздании контейнера.** В них находятся конфигурация, служебные данные и состояние приложения.

## Управление

Все команды выполняются из каталога, где находится `compose.yaml`.

```bash
# Состояние контейнера
docker compose ps

# Логи в реальном времени
docker compose logs -f --tail=100 smb-manager

# Перезапуск
docker compose restart smb-manager

# Остановка контейнера (данные сохраняются)
docker compose down

# Запуск
docker compose up -d
```

## Обновление

После публикации новой версии образа:

```bash
cd /opt/compose-projects/smb

# Загрузить свежий образ
docker compose pull

# Пересоздать контейнер с новым образом
docker compose up -d --wait --wait-timeout 60

# Проверить состояние
docker compose ps
curl -fsS http://127.0.0.1:8082/health
```

Сборка Docker на сервере не требуется — готовый образ загружается из GitHub Container Registry.

Перед обновлением production рекомендуется сохранить резервную копию `compose.yaml`, `.env`, `samba/`, `samba-lib/` и `state/`. Каталог `/mnt/samba` с пользовательскими файлами следует резервировать отдельно по принятой на сервере политике.

## Подключение SMB

В Windows откройте Проводник и введите:

```text
\\SERVER_IP\\SHARE_NAME
```

Например:

```text
\\192.168.1.100\\documents
```

## Переход с предыдущей версии

Если ранее использовались отдельные контейнеры backend и frontend, перед переходом проверьте, что Compose настроен на единый сервис `smb-manager` и использует прежние каталоги данных.

Остановить старые сервисы можно командой:

```bash
docker compose down --remove-orphans
```

**Не добавляйте флаг `-v`**: он может удалить именованные тома. Bind-mounted каталоги с данными не удаляются этой командой.

После этого выполните загрузку и запуск нового образа:

```bash
docker compose pull
docker compose up -d
docker compose ps
```

Во время перехода SMB и веб-панель будут кратковременно недоступны.

## Репозиторий

https://github.com/Podpeedami/smb-managerKDV
