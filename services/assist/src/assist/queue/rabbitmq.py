"""RabbitMQ 传输层（任务 10.4 / design G2）。

把 `assist.task` 队列消息交给既有 `AssistTaskConsumer`（幂等 + 重试 + DLQ），
本模块只负责 AMQP 连接、ack/nack 与死信投递。

重试语义：`AssistTaskConsumer.handle()` 返回 `retry` 时**不 nack 原消息**（否则
attempts 计数随消息体丢失，会无限重投），而是 ack 原消息后把 `attempts+1` 的
副本重新投递到同一队列；达到上限时由 `AssistTaskConsumer` 转为 `dlq`，再投到
`assist.task.dlq` 并 ack。这样「第 6 次失败进 DLQ」可被真实队列验证。

## 边界

- 只承非交互任务（内容安全抽检 / 指标聚合触发 / 反馈回流），不 import FastAPI；
- 连接/消费线程异常写日志后退出，不把主进程打挂；`stop()` 通过
  `add_callback_threadsafe` 停止消费并关闭连接。
"""

from __future__ import annotations

import json
import threading
import uuid
from typing import Any, Callable

import pika

from assist.core.logging import get_logger, log_event
from assist.queue.consumer import DONE, RETRY, AssistTaskConsumer, TaskMessage

logger = get_logger("assist.task.rabbitmq")

DEFAULT_QUEUE = "assist.task"
DEFAULT_DLQ = "assist.task.dlq"


class RabbitMqConsumer:
    """`assist.task` 的 RabbitMQ 消费者（线程内阻塞消费，可 start/stop）。"""

    def __init__(
        self,
        url: str,
        handlers: dict[str, Callable[[TaskMessage], None]],
        *,
        queue: str = DEFAULT_QUEUE,
        dlq_queue: str = DEFAULT_DLQ,
        prefetch: int = 10,
        idempotency: Any = None,
        parameters: Any = None,
        sleep: Callable[[float], None] | None = None,
    ) -> None:
        self.url = url
        self.queue = queue
        self.dlq_queue = dlq_queue
        self.prefetch = prefetch
        self._parameters = parameters or pika.URLParameters(url)
        self._consumer = AssistTaskConsumer(
            handlers, idempotency=idempotency, dlq=self._publish_dlq, sleep=sleep
        )
        self._thread: threading.Thread | None = None
        self._connection: Any = None
        self._channel: Any = None
        self._stop = threading.Event()
        self.last_error: str | None = None

    # -- 生命周期 -------------------------------------------------------
    def start(self) -> None:
        if self._thread is not None and self._thread.is_alive():
            return
        self._stop.clear()
        self._thread = threading.Thread(target=self._run, name="assist-task-consumer", daemon=True)
        self._thread.start()

    def stop(self, timeout: float = 5.0) -> None:
        self._stop.set()
        connection = self._connection
        channel = self._channel
        if connection is not None and channel is not None:
            try:
                connection.add_callback_threadsafe(channel.stop_consuming)
            except Exception:  # noqa: BLE001 - 连接可能已断开
                pass
        if self._thread is not None:
            self._thread.join(timeout=timeout)
            self._thread = None
        self._close()

    def _close(self) -> None:
        for item in (self._channel, self._connection):
            if item is not None:
                try:
                    item.close()
                except Exception:  # noqa: BLE001
                    pass
        self._channel = None
        self._connection = None

    @property
    def running(self) -> bool:
        return self._thread is not None and self._thread.is_alive()

    # -- 消费 -----------------------------------------------------------
    def _run(self) -> None:
        try:
            self._connection = pika.BlockingConnection(self._parameters)
            self._channel = self._connection.channel()
            self._channel.queue_declare(queue=self.queue, durable=True)
            self._channel.queue_declare(queue=self.dlq_queue, durable=True)
            self._channel.basic_qos(prefetch_count=self.prefetch)
            self._channel.basic_consume(queue=self.queue, on_message_callback=self._on_message)
            self._channel.start_consuming()
        except Exception as exc:  # noqa: BLE001 - 消费者线程异常不拖垮主进程
            self.last_error = str(exc)
            log_event(
                logger,
                "assist_task_consumer_failed",
                level="ERROR",
                error=type(exc).__name__,
            )
        finally:
            self._close()

    def _on_message(self, channel, method, properties, body: bytes) -> None:  # noqa: ANN001
        try:
            payload = json.loads(body.decode("utf-8"))
            message = TaskMessage(
                message_id=str(payload["messageId"]),
                kind=str(payload["kind"]),
                payload=dict(payload.get("payload") or {}),
                attempts=int(payload.get("attempts") or 0),
            )
        except Exception:  # noqa: BLE001 - 毒消息直接 DLQ，不占重试额度
            channel.basic_ack(delivery_tag=method.delivery_tag)
            self._publish_dlq(
                TaskMessage(message_id=f"poison_{uuid.uuid4().hex}", kind="poison", payload={}),
                reason="invalid_body",
            )
            return

        result = self._consumer.handle(message)
        if result == DONE:
            channel.basic_ack(delivery_tag=method.delivery_tag)
        elif result == RETRY:
            # 重新投递 attempts+1 的副本，保证重试计数不丢
            channel.basic_ack(delivery_tag=method.delivery_tag)
            self._publish(message, queue=self.queue, attempts=message.attempts + 1)
        else:
            channel.basic_ack(delivery_tag=method.delivery_tag)

    # -- 投递 -----------------------------------------------------------
    def _publish(self, message: TaskMessage, *, queue: str, attempts: int) -> None:
        if self._channel is None:
            return
        body = json.dumps(
            {
                "messageId": message.message_id,
                "kind": message.kind,
                "payload": message.payload,
                "attempts": attempts,
            },
            ensure_ascii=False,
        ).encode("utf-8")
        self._channel.basic_publish(
            exchange="",
            routing_key=queue,
            body=body,
            properties=pika.BasicProperties(delivery_mode=2),
        )

    def _publish_dlq(self, message: TaskMessage, reason: str = "") -> None:
        self._publish(message, queue=self.dlq_queue, attempts=message.attempts)
        log_event(
            logger,
            "assist_task_dlq_published",
            level="ERROR",
            kind=message.kind,
            reason=reason,
        )


def build_consumer(settings: Any, handlers: dict[str, Callable[[TaskMessage], None]]) -> RabbitMqConsumer | None:
    """按 `ASSIST_RABBITMQ_URL` 装配；未配置返回 None（单进程/测试模式）。"""

    url = str(getattr(settings, "rabbitmq_url", "") or "")
    if not url:
        return None
    return RabbitMqConsumer(url, handlers)


class RabbitMqPublisher:
    """同步投递器：把一条 `assist.task` 消息写进队列（评价回流转发用）。

    每次投递建一条短连接：评价提交是低频事件，连接成本可接受；不共享长连接，
    避免消费者线程与请求线程争用同一 channel（pika 的 BlockingConnection 非线程安全）。
    """

    def __init__(
        self,
        url: str,
        queue: str = DEFAULT_QUEUE,
        *,
        parameters: Any = None,
    ) -> None:
        self.url = url
        self.queue = queue
        self._parameters = parameters or pika.URLParameters(url)

    def publish(
        self, message_id: str, kind: str, payload: dict, attempts: int = 0
    ) -> None:
        connection = pika.BlockingConnection(self._parameters)
        try:
            channel = connection.channel()
            channel.queue_declare(queue=self.queue, durable=True)
            body = json.dumps(
                {
                    "messageId": message_id,
                    "kind": kind,
                    "payload": payload,
                    "attempts": attempts,
                },
                ensure_ascii=False,
            ).encode("utf-8")
            channel.basic_publish(
                exchange="",
                routing_key=self.queue,
                body=body,
                properties=pika.BasicProperties(delivery_mode=2),
            )
        finally:
            connection.close()

    def publish_feedback(self, record: Any) -> None:
        """`FeedbackService.on_submit` 的适配器：只投 ID 与评价结果，不投对话内容。"""

        self.publish(
            str(record.message_id),
            "feedback_reflux",
            {
                "messageId": record.message_id,
                "accountId": record.account_id,
                "useful": record.useful,
                # comment 已在 service 层脱敏，但回流只需评价结果；不投文本，减少留痕面
            },
        )
