#!/usr/bin/env python3
import hashlib
import os
import pathlib
import re
import sqlite3
import sys
import tarfile


def fail(message):
    raise SystemExit(message)


def validate_attachment_blobs(connection, root):
    table = connection.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'attachments'").fetchone()
    if not table:
        return

    columns = {row[1] for row in connection.execute('PRAGMA table_info(attachments)')}
    required = {'owner_user_id', 'blob_key', 'size_bytes', 'sha256'}
    if not required.issubset(columns):
        fail('Database attachment validation failed: attachments table is missing required columns')

    for owner_id, blob_key, expected_size, expected_hash in connection.execute(
        'SELECT owner_user_id, blob_key, size_bytes, sha256 FROM attachments'
    ):
        if not isinstance(owner_id, str) or not owner_id:
            fail('Database attachment validation failed: invalid attachment owner')
        if not isinstance(blob_key, str) or not re.fullmatch(r'[0-9a-f-]{36}', blob_key):
            fail('Database attachment validation failed: invalid attachment blob key')
        if not isinstance(expected_size, int) or expected_size <= 0:
            fail(f'Database attachment validation failed: invalid size for blob {blob_key}')
        if not isinstance(expected_hash, str) or not re.fullmatch(r'[0-9a-f]{64}', expected_hash):
            fail(f'Database attachment validation failed: invalid SHA-256 for blob {blob_key}')

        validate_attachment_blob(root, owner_id, blob_key, expected_size, expected_hash)


def validate_attachment_blob(root, owner_id, blob_key, expected_size, expected_hash):
    owner_key = hashlib.sha256(owner_id.encode('utf-8')).hexdigest()
    blob_path = root / 'files' / owner_key / blob_key
    if not blob_path.is_file() or blob_path.is_symlink():
        fail(f'Backup attachment validation failed: blob is missing or not a regular file: {owner_key}/{blob_key}')

    size = 0
    digest = hashlib.sha256()
    try:
        with blob_path.open('rb') as source:
            while chunk := source.read(1024 * 1024):
                size += len(chunk)
                digest.update(chunk)
    except OSError as error:
        fail(f'Backup attachment validation failed for {owner_key}/{blob_key}: {error}')
    if size != expected_size:
        fail(f'Backup attachment validation failed: size mismatch for blob {owner_key}/{blob_key}')
    if digest.hexdigest() != expected_hash:
        fail(f'Backup attachment validation failed: SHA-256 mismatch for blob {owner_key}/{blob_key}')


def validate_archive_members(root, members):
    seen = set()
    for member in members:
        name = pathlib.PurePosixPath(member.name)
        if name.is_absolute() or any(part in ("..", "") for part in name.parts):
            fail(f"Unsafe archive path: {member.name}")
        if member.name == ".":
            continue
        if member.name in seen:
            fail(f"Duplicate archive path: {member.name}")
        seen.add(member.name)
        if not (member.isdir() or member.isfile()):
            fail(f"Unsupported archive entry: {member.name}")
        target = (root / pathlib.Path(*name.parts)).resolve()
        if target != root and root not in target.parents:
            fail(f"Unsafe archive path: {member.name}")


def extract(archive, destination):
    root = pathlib.Path(destination).resolve()
    try:
        with tarfile.open(archive, "r:gz") as bundle:
            members = bundle.getmembers()
            validate_archive_members(root, members)
            for member in members:
                if member.name == ".":
                    continue
                name = pathlib.PurePosixPath(member.name)
                target = root.joinpath(*name.parts)
                if member.isdir():
                    target.mkdir(parents=True, exist_ok=True)
                    target.chmod(0o700)
                else:
                    target.parent.mkdir(parents=True, exist_ok=True)
                    with bundle.extractfile(member) as source, target.open("xb") as output:
                        while chunk := source.read(1024 * 1024):
                            output.write(chunk)
                    target.chmod(0o600)
    except (tarfile.TarError, OSError) as error:
        fail(f"Cannot read backup archive: {error}")

    database = root / "milaboard.sqlite"
    uploads = root / "files"
    if not database.is_file() or not uploads.is_dir():
        fail("Backup must contain milaboard.sqlite and the files directory")
    try:
        connection = sqlite3.connect(f"file:{database}?mode=ro", uri=True)
        try:
            result = connection.execute("PRAGMA integrity_check").fetchone()
            foreign_key_error = connection.execute("PRAGMA foreign_key_check").fetchone()
            validate_attachment_blobs(connection, root)
        finally:
            connection.close()
    except sqlite3.Error as error:
        fail(f"Database validation failed: {error}")
    if result != ("ok",):
        fail(f"Database integrity check failed: {result}")
    if foreign_key_error:
        fail(f"Database foreign-key check failed: {foreign_key_error}")


if len(sys.argv) != 3:
    fail("Usage: container-archive.py BACKUP.tar.gz DESTINATION")
extract(sys.argv[1], sys.argv[2])
