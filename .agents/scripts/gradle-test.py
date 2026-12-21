"""저장소 루트 또는 backend/에서 실행한다. 한 작업 트리의 JUnit·JaCoCo 출력을 한 번에 한 실행만 쓴다."""
import fcntl
from hashlib import sha256
import os
from pathlib import Path
import subprocess
import sys
import time


def inputs():
    paths = subprocess.check_output([
        "git", "-C", "..", "ls-files", "-co", "--exclude-standard", "-z", "--",
        "backend", "contracts", "shared", "frontend/content", "docs/examples", "_workspace/features"
    ])
    digest = sha256(repr(sorted(os.environ.items())).encode())
    for name in paths.split(b"\0")[:-1]:
        file = Path("..") / os.fsdecode(name)
        digest.update(name + b"\0")
        digest.update(sha256(file.read_bytes()).digest() if file.is_file() else b"deleted")
    return digest.hexdigest()


def proof(since):
    report = Path("build/reports/jacoco/test/jacocoTestReport.xml")
    tests = Path("build/test-results/test").glob("TEST-*.xml")

    def fresh(path):
        return path.is_file() and path.stat().st_size and path.stat().st_mtime_ns >= since

    if not fresh(report) or not any(map(fresh, tests)):
        sys.exit("backend 새 테스트 결과 없음")
    return sha256(report.read_bytes()).hexdigest()


def test(args):
    requested = time.time_ns()
    show = args == ["--proof"]
    if show:
        args = []
    if args and (len(args) != 2 or args[0] != "--tests" or not args[1]):
        sys.exit("전체 검사 또는 --tests <패턴>만 지정한다")
    Path(".gradle").mkdir(exist_ok=True)
    with open(".gradle/magu-test.lock", "a+") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        before = inputs()
        lock.seek(0)
        previous = lock.read().split()
        # 겹쳐서 대기하던 전체 검사만 방금 끝난 성공 결과를 공유한다.
        if not args and len(previous) == 4:
            start, end, key, digest = previous
            if int(end) >= requested and key == before and proof(int(start)) == digest:
                if show:
                    print(digest)
                return
        lock.truncate(0)
        start = time.time_ns()
        result = subprocess.run(["./gradlew", "test", "--rerun", "--no-build-cache", *args],
                                stdout=sys.stderr, pass_fds=(lock.fileno(),))
        if result.returncode:
            sys.exit(result.returncode)
        if inputs() != before:
            sys.exit("Gradle 검사 중 입력 변경. 같은 후보로 다시 검사한다")
        if not args:
            digest = proof(start)
            lock.write(f"{start} {time.time_ns()} {before} {digest}\n")
            if show:
                print(digest)


if __name__ == "__main__":
    if Path("backend/gradlew").is_file():
        os.chdir("backend")
    test(sys.argv[1:])
