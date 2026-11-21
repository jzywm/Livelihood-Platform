"""RabbitMQ 消费真实联调（任务 10.4）：ack、幂等、重试与 DLQ。

默认跳过；`ASSIST_TEST_RABBITMQ=1` 时连接 127.0.0.1:5672（assist/assist）。
"""

from __future__ import annotations

import json
import os
import time
import uuid

import pika
import pytest

from assist.queue.consumer import AssistTaskConsumer  # noqa: F401 - 确认协议可导入
from assist.queue.rabbitmq import RabbitMqConsumer, RabbitMqPublisher

pytestmark = pytest.mark.skipif(
    not os.getenv("ASSIST_TEST_RABBITMQ"),
    reason="需要真实 RabbitMQ：设置 ASSIST_TEST_RABBITMQ=1",
)

URL = os.getenv("ASSIST_TEST_RABBITMQ_URL", "amqp://assist:assist@127.0.0.1:5672/%2F")


def _connection() -> pika.BlockingConnection:
    return pika.BlockingConnection(pika.URLParameters(URL))


def _declare(queue: str) -> None:
    connection = _connection()
    channel = connection.channel()
    channel.queue_declare(queue=queue, durable=True)
    connection.close()


def _publish(queue: str, body: dict) -> None:
    connection = _connection()
    channel = connection.channel()
    channel.basic_publish(
        exchange="",
        routing_key=queue,
        body=json.dumps(body, ensure_ascii=False).encode("utf-8"),
        properties=pika.BasicProperties(delivery_mode=2),
    )
    connection.close()


def _get(queue: str) -> dict | None:
    connection = _connection()
    channel = connection.channel()
    method, _, body = channel.basic_get(queue=queue, auto_ack=True)
    connection.close()
    if method is None:
        return None
    return json.loads(body.decode("utf-8"))


def _delete(*queues: str) -> None:
    connection = _connection()
    channel = connection.channel()
    for queue in queues:
        channel.queue_delete(queue=queue)
    connection.close()


def _wait(predicate, timeout: float = 5.0) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return True
        time.sleep(0.05)
    return predicate()


def _consumer(queue: str, dlq: str, handlers: dict) -> RabbitMqConsumer:
    _declare(queue)
    _declare(dlq)
    return RabbitMqConsumer(
        URL,
        handlers,
        queue=queue,
        dlq_queue=dlq,
        sleep=lambda _: None,
    )


def test_message_is_consumed_and_acked() -> None:
    suffix = uuid.uuid4().hex[:8]
    queue, dlq = f"assist.test.{suffix}", f"assist.test.dlq.{suffix}"
    seen: list[dict] = []
    consumer = _consumer(queue, dlq, {"ping": lambda message: seen.append(message.payload)})
    try:
        consumer.start()
        _publish(queue, {"messageId": "m-1", "kind": "ping", "payload": {"x": 1}})
        assert _wait(lambda: seen == [{"x": 1}])
        assert _get(queue) is None, "成功消费后不应残留在队列"
    finally:
        consumer.stop()
        _delete(queue, dlq)


def test_duplicate_message_id_is_idempotent() -> None:
    suffix = uuid.uuid4().hex[:8]
    queue, dlq = f"assist.test.{suffix}", f"assist.test.dlq.{suffix}"
    calls: list[str] = []
    consumer = _consumer(queue, dlq, {"ping": lambda message: calls.append(message.message_id)})
    try:
        consumer.start()
        _publish(queue, {"messageId": "m-dup", "kind": "ping", "payload": {}})
        _publish(queue, {"messageId": "m-dup", "kind": "ping", "payload": {}})
        time.sleep(0.8)
        assert calls == ["m-dup"], "同一 messageId 只应处理一次"
    finally:
        consumer.stop()
        _delete(queue, dlq)


def test_publisher_delivers_feedback_reflux_without_comment() -> None:
    """9.5/10.4：评价回流转发只投 ID 与结果，不投对话文本。"""
    suffix = uuid.uuid4().hex[:8]
    queue = f"assist.test.pub.{suffix}"
    _declare(queue)
    try:
        publisher = RabbitMqPublisher(URL, queue=queue)
        publisher.publish_feedback(
            type("Record", (), {"message_id": "msg-1", "account_id": "acc-1", "useful": True})()
        )
        body = _get(queue)
        assert body is not None
        assert body["kind"] == "feedback_reflux"
        assert body["payload"] == {"messageId": "msg-1", "accountId": "acc-1", "useful": True}
        assert "comment" not in body["payload"]
    finally:
        _delete(queue)


def test_failing_handler_reaches_dlq_after_max_attempts() -> None:
    suffix = uuid.uuid4().hex[:8]
    queue, dlq = f"assist.test.{suffix}", f"assist.test.dlq.{suffix}"

    def boom(message):  # noqa: ANN001
        raise RuntimeError("boom")

    consumer = _consumer(queue, dlq, {"boom": boom})
    try:
        consumer.start()
        _publish(queue, {"messageId": "m-dlq", "kind": "boom", "payload": {}})
        dead: dict | None = None

        def has_dead() -> bool:
            nonlocal dead
            dead = _get(dlq)
            return dead is not None

        assert _wait(has_dead, timeout=8.0), "第 6 次失败应进入 DLQ"
        assert dead is not None and dead["kind"] == "boom"
        assert dead["attempts"] == 5
    finally:
        consumer.stop()
        _delete(queue, dlq)
