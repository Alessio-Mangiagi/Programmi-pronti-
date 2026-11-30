# "><(((º> sabusabu <º)))><"
"""notifiche nella campanella e riepilogo giornaliero via email (voce 33)

- users.email_digest: con le email accese, True = un riepilogo al giorno (default scelto dall'utente il
  30/11/2026, risposta 1a), False = una email per evento come prima. Gli account esistenti con le email
  accese passano al riepilogo; chi le aveva spente resta senza.
- users.digest_sent_at: ultimo riepilogo, per mandarne uno al giorno.
- notifications.read_at: letta nella campanella (solo le righe del canale "inapp").

Revision ID: 3d4e5f607182
Revises: 2c3d4e5f6071
Create Date: 2026-11-30 10:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '3d4e5f607182'
down_revision: Union[str, Sequence[str], None] = '2c3d4e5f6071'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    with op.batch_alter_table('users', schema=None) as batch_op:
        batch_op.add_column(sa.Column('email_digest', sa.Boolean(), nullable=False, server_default=sa.true()))
        batch_op.add_column(sa.Column('digest_sent_at', sa.DateTime(), nullable=True))
    with op.batch_alter_table('notifications', schema=None) as batch_op:
        batch_op.add_column(sa.Column('read_at', sa.DateTime(), nullable=True))
        # la campanella chiede le righe inapp di un utente, le più recenti prima
        batch_op.create_index('ix_notifications_inbox', ['user_id', 'channel', 'created_at'], unique=False)


def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('notifications', schema=None) as batch_op:
        batch_op.drop_index('ix_notifications_inbox')
        batch_op.drop_column('read_at')
    with op.batch_alter_table('users', schema=None) as batch_op:
        batch_op.drop_column('digest_sent_at')
        batch_op.drop_column('email_digest')
