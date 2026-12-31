import { HttpEventType, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { CollaborationChat } from './collaboration-chat';

describe('Collaboration Chat', () => {
  const url = '/api/collaboration/i1/chat';
  function open(enabled = true) {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const fixture = TestBed.createComponent(CollaborationChat);
    fixture.componentRef.setInput('itemId', 'i1');
    fixture.componentRef.setInput('titleText', 'Saved title');
    fixture.componentRef.setInput('body', 'Private context');
    fixture.componentRef.setInput('entries', [{ kind: 'Comment', body: 'Previous idea' }]);
    fixture.detectChanges();
    const chat = fixture.componentInstance;
    const http = TestBed.inject(HttpTestingController);
    http.expectNone(url);
    chat.open();
    http.expectOne({ method: 'GET', url }).flush({ enabled, provider: 'OpenAI', model: 'example' });
    fixture.detectChanges();
    return { fixture, chat, http };
  }

  it('keeps notes in memory when disabled and saves only the reviewed Comment', () => {
    const { chat, http, fixture } = open(false);
    chat.message = 'private brainstorming';
    chat.send();
    expect(chat.turns()[0].text).toBe('private brainstorming');
    http.verify();
    chat.summary = 'Only this';
    const posted = vi.fn();
    chat.posted.subscribe(posted);
    fixture.detectChanges();
    fixture.nativeElement.querySelector('button[aria-label="Add as Comment"]').click();
    chat.post();
    const comment = http.expectOne('/api/collaboration/i1/comments');
    expect(comment.request.body).toEqual({ text: 'Only this', kind: 'Comment' });
    comment.flush({ id: 'saved', body: 'Only this', kind: 'Comment' });
    expect(posted).toHaveBeenCalledTimes(1);
    expect(chat.summary).toBe('');
    http.verify();
  });

  it('streams partial lines, includes saved context by default and never submits a generated summary automatically', () => {
    const { chat, http } = open();
    chat.message = 'What if?';
    chat.send();
    const first = http.expectOne(url);
    expect(first.request.body.context).toContain('Private context');
    expect(first.request.body.turns).toEqual([{ role: 'user', text: 'What if?' }]);
    const chunk = '{"text":"One"}\n{"te';
    first.event({ type: HttpEventType.DownloadProgress, loaded: chunk.length, partialText: chunk });
    expect(chat.pending()).toBe('One');
    first.flush(chunk + 'xt":" idea"}\n{"done":true}\n');
    expect(chat.turns()[1].text).toBe('One idea');
    chat.selectContext(true);
    expect(chat.context).toContain('Previous idea');
    chat.custom = 'Reviewed excerpt';
    chat.send(true);
    const summary = http.expectOne(url);
    expect(summary.request.body.context).toBe('Reviewed excerpt');
    expect(summary.request.body.summarize).toBe(true);
    summary.flush('{"text":"Proposed conclusion"}\n{"done":true}\n');
    expect(chat.summary).toBe('Proposed conclusion');
    http.verify();
    chat.summary = 'Edited conclusion';
    chat.post();
    const save = http.expectOne('/api/collaboration/i1/comments');
    expect(save.request.body).toEqual({ text: 'Edited conclusion', kind: 'Comment' });
    save.flush(null, { status: 403, statusText: 'Forbidden' });
    expect(chat.summary).toBe('Edited conclusion');
    http.verify();
  });

  it('keeps input on a truncated response or stop and cancels the request on navigation', () => {
    const { chat, http, fixture } = open();
    chat.message = 'Retry me';
    chat.send();
    http.expectOne(url).flush('{"text":"cut off"}\n');
    expect(chat.turns()).toEqual([]);
    expect(chat.message).toBe('Retry me');
    chat.send();
    const stopped = http.expectOne(url);
    chat.stop();
    expect(stopped.cancelled).toBe(true);
    chat.send();
    const pending = http.expectOne(url);
    fixture.destroy();
    expect(pending.cancelled).toBe(true);
    http.verify();
  });

  it('labels the topic and explains a rejected model without exposing provider data', () => {
    const { chat, fixture, http } = open();
    chat.message = 'ping';
    chat.send();
    http.expectOne(url).flush('{"failed":true,"reason":"request","detail":"private"}\n');
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.topic')?.textContent).toContain('Collaboration item');
    expect(root.querySelector('[role="status"]')?.textContent).toContain('API model ID');
    expect(root.textContent).not.toContain('private');
    expect(chat.message).toBe('ping');
    http.verify();
  });

  it('shares only saved allowlisted fields and honors exclusions and opt-out', () => {
    const { chat, fixture, http } = open();
    fixture.componentRef.setInput('saved', {values:{Branch:'feature', Repos:'blog', Tags:'tag-id', Approval:'Pending', Sources:'reference', Secret:'hidden', Author:'internal-id'},display:{Author:'Bill', Tags:'ux'}});
    fixture.detectChanges();
    expect(chat.context).toContain('Branch: feature');
    expect(chat.context).toContain('Bill');
    expect(chat.context).toContain('Tags: ux');
    expect(chat.context).not.toMatch(/hidden|internal-id/);
    expect(fixture.nativeElement.querySelector('dialog table')).toBeTruthy();
    chat.toggle('Replies');
    expect(chat.context).not.toContain('Previous idea');
    chat.selectContext(false);
    chat.message = 'hello';
    chat.send();
    expect(http.expectOne(url).request.body.context).toBe('');
  });

  it('shows omissions, keeps recent replies and bounds the preview', () => {
    const {chat, fixture} = open();
    fixture.componentRef.setInput('body','A'.repeat(20000));
    fixture.componentRef.setInput('entries',Array.from({length:25},(_,i)=>({kind:'Question',body:'reply '+i+' '+'x'.repeat(950)})));
    fixture.detectChanges();
    expect(chat.context.length).toBeLessThanOrEqual(16000);
    expect(chat.context).toContain('reply 24 ');
    expect(chat.context).not.toContain('reply 0 ');
    expect(fixture.nativeElement.textContent).toContain('shortened');
  });
});
