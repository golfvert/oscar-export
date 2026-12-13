"""Publish a WNM to an MQTT broker (mqtt://, mqtts://, ws://, wss://)."""

import json
import logging
import ssl
import time
from urllib.parse import urlparse
import uuid

import paho.mqtt.client as mqtt

LOGGER = logging.getLogger(__name__)

_DEFAULT_PORTS = {'mqtt': 1883, 'mqtts': 8883, 'ws': 80, 'wss': 443}


def publish(message: dict, topic: str, broker: str, username: str | None,
            password: str | None, retries: int = 3, timeout: int = 30) -> None:
    url = urlparse(broker)
    if url.scheme not in _DEFAULT_PORTS:
        raise ValueError(f'Unsupported broker scheme: {broker}')

    payload = json.dumps(message)
    last_exc = None
    for attempt in range(1, retries + 1):
        client = mqtt.Client(
            mqtt.CallbackAPIVersion.VERSION2,
            client_id=f'oscar-export-{uuid.uuid4().hex[:12]}',
            transport='websockets' if url.scheme in ('ws', 'wss') else 'tcp')
        if url.scheme in ('ws', 'wss'):
            client.ws_set_options(path=url.path or '/')
        if url.scheme in ('mqtts', 'wss'):
            client.tls_set(cert_reqs=ssl.CERT_REQUIRED)
        if username:
            client.username_pw_set(username, password)
        try:
            client.connect(url.hostname, url.port or _DEFAULT_PORTS[url.scheme],
                           keepalive=60)
            client.loop_start()
            info = client.publish(topic, payload, qos=1)
            info.wait_for_publish(timeout=timeout)
            if not info.is_published():
                raise RuntimeError(f'Publish not acknowledged (rc={info.rc})')
            LOGGER.info(f'Published WNM {message["id"]} on {topic}')
            return
        except Exception as exc:  # network errors, auth refused, timeouts
            last_exc = exc
            LOGGER.warning(f'MQTT publish failed (attempt {attempt}/{retries}): {exc}')
            time.sleep(10 * attempt)
        finally:
            client.loop_stop()
            client.disconnect()
    raise RuntimeError('MQTT publish failed') from last_exc
