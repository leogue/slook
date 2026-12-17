FROM python:3.13-slim
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch==2.11.0 torchvision==0.26.0 \
 && pip install --no-cache-dir 'transformers==5.23.0' 'opencv-python-headless>=4.10,<5' 'pillow>=13,<14'
ENV HF_HUB_OFFLINE=1 HF_HOME=/tmp/hf HF_HUB_DISABLE_TELEMETRY=1 HOME=/tmp PYTHONDONTWRITEBYTECODE=1 OMP_NUM_THREADS=2
COPY server.py check.py /opt/clipstral/
USER 10002:10002
CMD ["python", "-I", "/opt/clipstral/server.py"]
