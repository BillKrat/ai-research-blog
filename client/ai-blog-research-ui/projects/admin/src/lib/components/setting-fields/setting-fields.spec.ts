import { TestBed } from '@angular/core/testing';
import { SettingFields, SettingChange } from './setting-fields';

describe('SettingFields with choices', () => {
  it('draws a drop-down for a setting that has choices, shows the saved one and reports a change', () => {
    const fixture = TestBed.createComponent(SettingFields);
    fixture.componentRef.setInput('definitions', [{ name: 'ColorMode', label: 'Colour mode', description: '', kind: 'Text', default: 'dark', maxLength: 10, choices: ['dark', 'light'] }]);
    fixture.componentRef.setInput('values', { ColorMode: 'light' });
    const changes: SettingChange[] = [];
    fixture.componentInstance.changed.subscribe((c) => changes.push(c));
    fixture.detectChanges();
    const select = (fixture.nativeElement as HTMLElement).querySelector('select') as HTMLSelectElement;

    expect(Array.from(select.options).map((o) => o.value)).toEqual(['dark', 'light']);
    expect(select.value).toBe('light');

    select.value = 'dark';
    select.dispatchEvent(new Event('change'));

    expect(changes).toEqual([{ name: 'ColorMode', value: 'dark' }]);
  });
});
