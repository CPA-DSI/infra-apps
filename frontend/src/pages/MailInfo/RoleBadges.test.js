import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { EditableRoleBadge } from './RoleBadges';

describe('EditableRoleBadge', () => {
  it('affiche toujours le rôle de la ligne courante, même quand la ligne change', () => {
    const { rerender } = render(
      <EditableRoleBadge row={{ id_user: 1, role: 'IT_ADMIN' }} onRoleChange={vi.fn()} />
    );
    expect(screen.getByText('Admin IT')).toBeInTheDocument();

    // Même composant réutilisé pour un autre utilisateur (filtre, tri, rechargement).
    rerender(<EditableRoleBadge row={{ id_user: 2, role: 'USER' }} onRoleChange={vi.fn()} />);
    expect(screen.queryByText('Admin IT')).not.toBeInTheDocument();
    expect(screen.getByText('Utilisateur')).toBeInTheDocument();
  });

  it('transmet le nouveau rôle sans le changer localement (en attente de confirmation)', () => {
    const onRoleChange = vi.fn();
    const row = { id_user: 1, role: 'USER' };
    render(<EditableRoleBadge row={row} onRoleChange={onRoleChange} />);

    fireEvent.click(screen.getByTitle('Cliquez pour modifier le rôle'));
    fireEvent.change(screen.getByLabelText('Rôle'), { target: { value: 'IT_ADMIN' } });

    expect(onRoleChange).toHaveBeenCalledWith(row, 'IT_ADMIN');
    // Tant que le serveur n'a pas renvoyé la ligne mise à jour, le badge reste sur le rôle réel.
    expect(screen.getByText('Utilisateur')).toBeInTheDocument();
  });

  it("n'appelle rien si le rôle choisi est identique", () => {
    const onRoleChange = vi.fn();
    render(<EditableRoleBadge row={{ id_user: 1, role: 'USER' }} onRoleChange={onRoleChange} />);

    fireEvent.click(screen.getByTitle('Cliquez pour modifier le rôle'));
    fireEvent.change(screen.getByLabelText('Rôle'), { target: { value: 'USER' } });

    expect(onRoleChange).not.toHaveBeenCalled();
  });
});
