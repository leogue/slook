import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  Alert,
  Avatar,
  avatarTone,
  Button,
  Checkbox,
  ClassificationBadge,
  DataTable,
  IconButton,
  Menu,
  type MenuHandle,
  PanelResizer,
  Segment,
  Select,
  TextField,
  Toolbar,
} from '#ui';

describe('Button', () => {
  it('renders a button of type "button" by default, or a link with href', () => {
    render(
      <>
        <Button>Publier</Button>
        <Button href="/aide">Aide</Button>
      </>,
    );
    expect(screen.getByRole('button', { name: 'Publier' })).toHaveAttribute('type', 'button');
    expect(screen.getByRole('link', { name: 'Aide' })).toHaveAttribute('href', '/aide');
  });
});

describe('IconButton', () => {
  it('requires an accessible name and exposes its pressed state', () => {
    render(<IconButton label="Notifications" pressed />);
    expect(screen.getByRole('button', { name: 'Notifications' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('takes the toolbar look inside a Toolbar', () => {
    render(
      <Toolbar label="Actions" variant="vibrant">
        <IconButton label="Modifier" />
      </Toolbar>,
    );
    expect(screen.getByRole('button', { name: 'Modifier' })).toHaveClass(
      'text-on-primary-container',
    );
  });
});

describe('Segment', () => {
  it('collapses the check mark when not pressed and hides it from screen readers', () => {
    render(<Segment pressed={false}>Jour</Segment>);
    const button = screen.getByRole('button', { name: 'Jour' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    const check = button.querySelector('svg')?.parentElement;
    expect(check).toHaveAttribute('aria-hidden', 'true');
    expect(check).toHaveClass('w-0', 'opacity-0');
  });
});

describe('TextField', () => {
  it('links the error to the input and marks it invalid', () => {
    render(<TextField label="Nom" help="Visible par tous." error="Nom déjà utilisé." />);
    const input = screen.getByLabelText('Nom');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Nom déjà utilisé.');
  });
});

describe('Checkbox', () => {
  it('sets the indeterminate DOM property', () => {
    render(<Checkbox indeterminate>Tous</Checkbox>);
    expect((screen.getByLabelText('Tous') as HTMLInputElement).indeterminate).toBe(true);
  });
});

describe('Alert', () => {
  it('announces success politely and errors assertively', () => {
    render(
      <>
        <Alert tone="success">Ajoutée.</Alert>
        <Alert>Échec.</Alert>
      </>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Ajoutée.');
    expect(screen.getByRole('alert')).toHaveTextContent('Échec.');
  });
});

describe('ClassificationBadge', () => {
  it('writes the name only when it differs from the code', () => {
    const { rerender } = render(<ClassificationBadge level={2} name="c2" />);
    expect(screen.getByText('C2').parentElement).toHaveTextContent(/^C2$/);
    rerender(<ClassificationBadge level={2} name="Interne" />);
    expect(screen.getByText('C2').parentElement).toHaveTextContent('C2Interne');
  });
});

describe('DataTable', () => {
  it('shows the empty message when there is no item', () => {
    render(
      <DataTable
        label="Membres"
        columns={[{ label: 'Nom' }]}
        items={[] as { id: string }[]}
        row={() => null}
        empty="Aucun membre."
      />,
    );
    expect(screen.getByRole('table', { name: 'Membres' })).toHaveTextContent('Aucun membre.');
  });
});

describe('Menu', () => {
  it('opens on demand, moves with arrows, selects and closes on Escape', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const menu = createRef<MenuHandle>();
    render(
      <Menu
        ref={menu}
        label="Compte"
        items={[
          { label: 'Réglages', onSelect },
          { label: 'Indisponible', onSelect: () => {}, disabled: true },
          'separator',
          { label: 'Se déconnecter', onSelect: () => {}, danger: true },
        ]}
      />,
    );
    expect(screen.queryByRole('menu')).toBeNull();

    act(() => menu.current?.open({ x: 10, y: 10 }));
    expect(screen.getByRole('menuitem', { name: 'Réglages' })).toHaveFocus();

    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Se déconnecter' })).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();

    act(() => menu.current?.open({ x: 10, y: 10 }));
    await user.click(screen.getByRole('menuitem', { name: 'Réglages' }));
    expect(onSelect).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('Select', () => {
  const options = [
    { value: 'member', label: 'Membre' },
    { value: 'admin', label: 'Administrateur' },
    { value: 'owner', label: 'Propriétaire', disabled: true },
    { value: 'guest', label: 'Invité' },
  ];

  it('opens with the keyboard, skips disabled options and selects with Enter', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <Select label="Rôle" options={options} defaultValue="member" onValueChange={onValueChange} />,
    );
    const field = screen.getByRole('combobox', { name: 'Rôle' });
    expect(field).toHaveTextContent('Membre');

    field.focus();
    await user.keyboard('{ArrowDown}');
    expect(field).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('option', { name: 'Membre' })).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(field).toHaveAttribute(
      'aria-activedescendant',
      screen.getByRole('option', { name: 'Invité' }).id,
    );

    await user.keyboard('{Enter}');
    expect(onValueChange).toHaveBeenCalledWith('guest');
    expect(field).toHaveAttribute('aria-expanded', 'false');
    expect(field).toHaveTextContent('Invité');
    expect(field).toHaveFocus();
  });

  it('selects by click, closes on Escape and supports type-ahead', async () => {
    const user = userEvent.setup();
    render(<Select label="Rôle" options={options} name="role" />);
    const field = screen.getByRole('combobox', { name: 'Rôle' });
    expect(field).toHaveTextContent('Choisir');

    await user.click(field);
    await user.click(screen.getByRole('option', { name: 'Administrateur' }));
    expect(field).toHaveTextContent('Administrateur');
    expect(document.querySelector('input[name="role"]')).toHaveValue('admin');

    await user.click(field);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();

    field.focus();
    await user.keyboard('i');
    expect(field).toHaveAttribute(
      'aria-activedescendant',
      screen.getByRole('option', { name: 'Invité' }).id,
    );
  });
});

describe('Avatar colors', () => {
  it('derives a stable color from the name, whatever the case or spacing', () => {
    expect(avatarTone('Alice Martin')).toBe(avatarTone('  alice martin '));
    expect(avatarTone('Léa Roux')).toBe(avatarTone('Le\u0301a Roux'));
    for (const name of ['A', 'Bruno Petit', 'Chloé Durand', 'Zoé']) {
      expect(avatarTone(name)).toBeGreaterThanOrEqual(0);
      expect(avatarTone(name)).toBeLessThan(8);
    }
  });

  it('spreads names over the palette', () => {
    const names = Array.from({ length: 200 }, (_, index) => `Personne ${index}`);
    expect(new Set(names.map(avatarTone)).size).toBe(8);
  });

  it('keeps the agent color for agents and uses the seed when the label is empty', () => {
    render(
      <>
        <Avatar label="Agent de synthèse" kind="agent">
          AS
        </Avatar>
        <Avatar label="" seed="Alice Martin">
          AM
        </Avatar>
      </>,
    );
    expect(screen.getByText('AS')).toHaveClass('bg-agent-container');
    expect(screen.getByText('AM')).toHaveClass(`bg-avatar-${avatarTone('Alice Martin') + 1}`);
  });
});

describe('Menu choices', () => {
  it('exposes exclusive choices with their state, description and heading', () => {
    const menu = createRef<MenuHandle>();
    const onSelect = vi.fn();
    render(
      <Menu
        ref={menu}
        label="Notifications du canal"
        title="Vous notifier à propos de…"
        items={[
          {
            label: 'Tous les nouveaux messages',
            description: 'Chaque message.',
            checked: true,
            onSelect,
          },
          {
            label: 'Mettre en sourdine',
            description: 'Aucune notification.',
            checked: false,
            onSelect,
          },
        ]}
      />,
    );
    act(() => menu.current?.open({ x: 10, y: 10 }));
    expect(screen.getByText('Vous notifier à propos de…')).toBeInTheDocument();
    const all = screen.getByRole('menuitemradio', { name: /Tous les nouveaux messages/ });
    expect(all).toHaveAttribute('aria-checked', 'true');
    expect(all).toHaveFocus();
    expect(screen.getByRole('menuitemradio', { name: /Mettre en sourdine/ })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });
});

describe('PanelResizer', () => {
  function setup(value = 400) {
    const onChange = vi.fn();
    render(
      <PanelResizer
        label="Redimensionner le panneau"
        value={value}
        min={320}
        max={720}
        defaultValue={416}
        onChange={onChange}
      />,
    );
    return {
      onChange,
      handle: screen.getByRole('separator', { name: 'Redimensionner le panneau' }),
    };
  }

  it('is a focusable splitter that resizes with the keyboard, within its bounds', async () => {
    const user = userEvent.setup();
    const { onChange, handle } = setup(710);
    expect(handle).toHaveAttribute('aria-valuenow', '710');
    await user.tab();
    expect(handle).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(onChange).toHaveBeenLastCalledWith(720);
    await user.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenLastCalledWith(694);
    await user.keyboard('{End}');
    expect(onChange).toHaveBeenLastCalledWith(320);
  });

  it('widens the panel when dragged left and resets on double click', () => {
    const { onChange, handle } = setup(400);
    handle.setPointerCapture = () => {};
    fireEvent.pointerDown(handle, { button: 0, clientX: 500, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 450, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith(450);
    fireEvent.pointerUp(handle, { pointerId: 1 });
    fireEvent.doubleClick(handle);
    expect(onChange).toHaveBeenLastCalledWith(416);
  });
});
