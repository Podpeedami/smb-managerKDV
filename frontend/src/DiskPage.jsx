import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  HardDrive,
  RefreshCw,
  ShieldCheck
} from 'lucide-react';
import './DiskPage.css';

const API = '/api';

function formatBytes(value) {
  if (value === null || value === undefined) return '—';
  if (value === 0) return '0 Б';
  const units = ['Б', 'КиБ', 'МиБ', 'ГиБ', 'ТиБ'];
  const index = Math.min(
    Math.floor(Math.log(value) / Math.log(1024)),
    units.length - 1
  );
  return `${(value / Math.pow(1024, index)).toLocaleString('ru-RU', {
    maximumFractionDigits: index === 0 ? 0 : 2
  })} ${units[index]}`;
}

function DeviceDetails({ device }) {
  const details = [
    ['Тип', device.type || '—'],
    ['Размер', formatBytes(device.size)],
    ['Модель', device.model],
    ['Серийный номер', device.serial],
    ['Транспорт', device.tran],
    ['Файловая система', device.fstype],
    ['Метка', device.label],
    ['UUID', device.uuid],
    ['Точки монтирования', (device.mountpoints || []).filter(Boolean).join(', ') || '—']
  ].filter(([, value]) => value !== null && value !== undefined);

  return (
    <div className="diskDetails">
      {details.map(([label, value]) => (
        <div key={label}>
          <span>{label}</span>
          <b title={String(value)}>{String(value)}</b>
        </div>
      ))}
    </div>
  );
}

function PartitionRow({ partition }) {
  const mountpoints = (partition.mountpoints || []).filter(Boolean);
  return (
    <div className="diskPartition">
      <div className="diskPartitionHead">
        <b>{partition.path || partition.name}</b>
        <span>{formatBytes(partition.size)}</span>
        <span className={partition.fstype ? 'diskFs' : 'diskNoFs'}>
          {partition.fstype || 'ФС не определена'}
        </span>
      </div>
      <div className="diskPartitionMeta">
        {partition.label && <span>Метка: {partition.label}</span>}
        {partition.uuid && <span>UUID: <code>{partition.uuid}</code></span>}
        <span>Монтирование: {mountpoints.join(', ') || 'нет'}</span>
        {partition.ro && <span className="diskReadOnly">Только чтение</span>}
      </div>
    </div>
  );
}

function DiskCard({ device, onPrepare, preparing }) {
  const partitions = Array.isArray(device.children) ? device.children : [];
  const uninitialized = !device.fstype && partitions.length === 0;
  const allNodes = [device, ...partitions];
  const hasMounts = allNodes.some((item) => (item.mountpoints || []).some(Boolean));
  const canPrepare = device.type === "disk" && !device.ro && !device.rm && !hasMounts && Boolean(device.serial) && Boolean(device["maj:min"]);
  return (
    <article className="diskCard">
      <div className="diskCardHead">
        <div className="diskIcon"><HardDrive /></div>
        <div className="diskTitle">
          <h2>{device.path || device.name}</h2>
          <span>{device.model || 'Модель не определена'}{device.serial ? ` · ${device.serial}` : ''}</span>
        </div>
        <span className={uninitialized ? 'diskBadge diskBadgeMuted' : 'diskBadge'}>
          {uninitialized ? 'Без разметки' : 'Обнаружен'}
        </span>
      </div>
      <DeviceDetails device={device} />
      {partitions.length > 0 && (
        <div className="diskPartitions">
          <h3>Разделы ({partitions.length})</h3>
          {partitions.map((partition) => (
            <PartitionRow key={partition.path || partition.name} partition={partition} />
          ))}
        </div>
      )}
      {device.type === "disk" && (
        <div className="diskActions">
          <button
            className="danger"
            onClick={() => onPrepare(device)}
            disabled={!canPrepare || preparing}
            title={!canPrepare ? "Нужен несмонтированный диск с серийным номером и идентификатором устройства" : "Создать GPT, ext4 и смонтировать диск"}
          >
            {preparing ? "Подготовка диска..." : "Подготовить диск"}
          </button>
          <span>Операция полностью удалит текущую разметку и данные на диске.</span>
        </div>
      )}
    </article>
  );
}

export default function DiskPage() {
  const [inventory, setInventory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [preparingDevice, setPreparingDevice] = useState("");
  const [operationMessage, setOperationMessage] = useState("");

  const load = useCallback(async (background = false) => {
    if (background) setRefreshing(true);
    else setLoading(true);

    try {
      const response = await fetch(API + '/disks', {
        headers: {
          'x-admin-token': localStorage.getItem('smb_token') || ''
        }
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(body.detail || `HTTP ${response.status}`);
      }
      setInventory(body);
      setError('');
    } catch (err) {
      setError(err.message || 'Не удалось получить список дисков');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const prepareDisk = useCallback(async (device) => {
    const path = device.path || device.name;
    const accepted = window.confirm(
      `ВНИМАНИЕ: диск ${path} (${formatBytes(device.size)}) будет полностью очищен.\n\n` +
      "Будут удалены таблица разделов и все данные. Будет создан GPT, один раздел ext4 и постоянное монтирование.\n\nПродолжить?"
    );
    if (!accepted) return;
    const phrase = window.prompt(`Для подтверждения введите точно: FORMAT ${path}`);
    if (phrase !== `FORMAT ${path}`) {
      setOperationMessage("Подготовка отменена: подтверждающая фраза не совпала.");
      return;
    }

    setPreparingDevice(path);
    setOperationMessage("");
    setError("");
    try {
      const response = await fetch(API + "/disks/prepare", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-token": localStorage.getItem("smb_token") || ""
        },
        body: JSON.stringify({
          device: path,
          expected_serial: device.serial,
          expected_maj_min: device["maj:min"],
          expected_size: device.size,
          confirm: phrase
        })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.detail || body.message || `HTTP ${response.status}`);
      setOperationMessage(`Диск подготовлен: ${body.partition}, ext4 UUID ${body.uuid}, точка монтирования ${body.mountpoint}.`);
      await load(true);
    } catch (err) {
      setError(err.message || "Не удалось подготовить диск");
    } finally {
      setPreparingDevice("");
    }
  }, [load]);

  const disks = inventory?.devices || [];
  const partitionCount = disks.reduce(
    (total, disk) => total + (disk.children?.length || 0),
    0
  );

  return (
    <div className="diskPage">
      <div className="pageHead diskPageHead">
        <div>
          <h1>Физические диски</h1>
          <p>Устройства и разделы, обнаруженные операционной системой хоста.</p>
        </div>
        <button className="primary" onClick={() => load(true)} disabled={refreshing}>
          <RefreshCw className={refreshing ? 'diskSpin' : ''} />
          {refreshing ? 'Обновление...' : 'Обновить'}
        </button>
      </div>

      <div className="diskReadOnlyNotice">
        <ShieldCheck />
        <div>
          <b>Защищённое управление дисками</b>
          <span>Системный диск, смонтированные и съёмные устройства защищены. Подготовка выбранного диска необратимо удаляет все его данные и требует двух подтверждений.</span>
        </div>
      </div>
      {operationMessage && <div className="diskSuccess"><CheckCircle2 />{operationMessage}</div>}

      {error && (
        <div className="diskError">
          <AlertTriangle />
          <div>
            <b>Ошибка операции с диском или инвентаризации</b>
            <span>{error}. Проверьте host-side агент и подключение Unix-сокета к контейнеру.</span>
          </div>
        </div>
      )}

      {loading ? (
        <div className="panel diskLoading">Получение списка дисков...</div>
      ) : inventory ? (
        <>
          <div className="diskSummary">
            <div><span>Дисков</span><b>{disks.length}</b></div>
            <div><span>Разделов</span><b>{partitionCount}</b></div>
            <div><span>Версия схемы</span><b>{inventory.schema_version}</b></div>
            <div><span>Источник</span><b>{'Host-side агент'}</b></div>
          </div>
          {disks.length ? (
            <div className="diskGrid">
              {disks.map((device) => (
                <DiskCard key={device.path || device.name} device={device} onPrepare={prepareDisk} preparing={preparingDevice === (device.path || device.name)} />
              ))}
            </div>
          ) : (
            <div className="panel diskLoading">Физические диски не обнаружены.</div>
          )}
        </>
      ) : !error ? (
        <div className="panel diskLoading">Нет данных для отображения.</div>
      ) : null}

      <div className="diskFootnote">
        <CheckCircle2 />
        Инвентаризация выполняется фиксированной командой lsblk. Операции выполняет ограниченный host-side агент; контейнер не получает доступ к /dev.
      </div>
    </div>
  );
}
