import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  NotFoundException,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { Request } from 'express';
import { z } from 'zod';
import { DatabaseService } from '../../database/database.service';
import { contacts, conversations, messages } from '../../database/schema';
import { BotOrchestratorService } from '../ai-bots/bot-orchestrator.service';

const widgetMessageSchema = z.object({
  key: z.string().min(5),
  visitorId: z.string().min(4).max(64),
  visitorName: z.string().max(120).optional(),
  text: z.string().min(1).max(2000),
});

interface ResolvedWidget {
  [key: string]: unknown;
  tenant_id: string;
  connector_id: string;
  channel_id: string | null;
  name: string;
  config: Record<string, unknown>;
  is_active: boolean;
}

@Controller('widget')
export class WidgetPublicController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly botOrchestrator: BotOrchestratorService,
  ) {}

  private async resolveWidget(publicKey: string): Promise<ResolvedWidget> {
    const res = await this.databaseService.db.execute<ResolvedWidget>(
      sql`SELECT tenant_id, connector_id, channel_id, name, config, is_active FROM resolve_widget_by_key(${publicKey})`,
    );
    const row = res.rows[0];
    if (!row || !row.is_active || !row.channel_id) {
      throw new NotFoundException('Web Chat Widget tidak ditemukan atau nonaktif.');
    }
    return row;
  }

  @Get('config')
  async getConfig(@Query('key') key: string) {
    if (!key) throw new BadRequestException('Parameter key wajib diisi.');
    const widget = await this.resolveWidget(key);
    return {
      name: widget.name,
      greeting:
        (widget.config?.greeting as string) ||
        'Halo! Ada yang bisa kami bantu hari ini?',
      primaryColor: (widget.config?.primaryColor as string) || '#2563EB',
    };
  }

  @Get('messages')
  async getMessages(
    @Query('key') key: string,
    @Query('visitorId') visitorId: string,
  ) {
    if (!key || !visitorId) {
      throw new BadRequestException('Parameter key dan visitorId wajib diisi.');
    }
    const widget = await this.resolveWidget(key);
    const phoneKey = `web_${visitorId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

    return this.databaseService.runInTenantTransaction(widget.tenant_id, async (tx) => {
      const [contact] = await tx
        .select({ id: contacts.id })
        .from(contacts)
        .where(eq(contacts.phone, phoneKey))
        .limit(1);

      if (!contact) return [];

      const [conv] = await tx
        .select({ id: conversations.id })
        .from(conversations)
        .where(
          and(
            eq(conversations.contactId, contact.id),
            eq(conversations.channelId, widget.channel_id!),
          ),
        )
        .limit(1);

      if (!conv) return [];

      return tx
        .select({
          id: messages.id,
          direction: messages.direction,
          senderType: messages.senderType,
          content: messages.content,
          createdAt: messages.createdAt,
        })
        .from(messages)
        .where(eq(messages.conversationId, conv.id))
        .orderBy(asc(messages.createdAt))
        .limit(100);
    });
  }

  @Post('messages')
  async sendMessage(@Body() body: unknown) {
    const parsed = widgetMessageSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    const { key, visitorId, visitorName, text } = parsed.data;
    const widget = await this.resolveWidget(key);
    const cleanVisitor = `web_${visitorId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

    if (visitorName?.trim()) {
      await this.databaseService.runInTenantTransaction(widget.tenant_id, async (tx) => {
        await tx
          .insert(contacts)
          .values({
            tenantId: widget.tenant_id,
            phone: cleanVisitor,
            name: visitorName.trim(),
            tags: ['WebChat'],
          })
          .onConflictDoUpdate({
            target: [contacts.tenantId, contacts.phone],
            set: { name: visitorName.trim(), updatedAt: new Date() },
          });
      });
    }

    const result = await this.botOrchestrator.handleInboundMessage({
      tenantId: widget.tenant_id,
      channelId: widget.channel_id!,
      phone: cleanVisitor,
      text,
    });

    return {
      ok: true,
      replyText: result.replyText ?? null,
      handledBy: result.handledBy,
    };
  }

  @Get('embed.js')
  @Header('Content-Type', 'application/javascript; charset=utf-8')
  async getEmbedScript(@Query('key') key: string, @Req() req: Request) {
    if (!key) {
      return 'console.error("CRM WebChat: key missing");';
    }
    const widget = await this.resolveWidget(key);
    const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'http';
    const host = req.get('host') || 'localhost:3001';
    const apiBase = `${protocol}://${host}/api/v1/widget`;
    const color = String(widget.config?.primaryColor || '#2563EB');
    const title = String(widget.name || 'Live Chat').replace(/"/g, '\\"');
    const greeting = String(
      widget.config?.greeting || 'Halo! Ada yang bisa kami bantu hari ini?',
    ).replace(/"/g, '\\"');

    return `(function(){
  var KEY=${JSON.stringify(key)},API=${JSON.stringify(apiBase)},COLOR=${JSON.stringify(color)},TITLE=${JSON.stringify(title)},GREETING=${JSON.stringify(greeting)};
  var vid=localStorage.getItem("crm_wc_vid");if(!vid){vid="v"+Math.random().toString(36).slice(2,10);localStorage.setItem("crm_wc_vid",vid);}
  var btn=document.createElement("button");
  btn.innerHTML="💬";
  btn.style.cssText="position:fixed;bottom:20px;right:20px;z-index:99999;width:56px;height:56px;border-radius:50%;border:none;background:"+COLOR+";color:#fff;font-size:24px;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,0.2);";
  var box=document.createElement("div");
  box.style.cssText="display:none;position:fixed;bottom:88px;right:20px;z-index:99999;width:340px;max-width:92vw;height:460px;background:#fff;border-radius:16px;box-shadow:0 12px 36px rgba(0,0,0,0.18);overflow:hidden;flex-direction:column;font-family:system-ui,sans-serif;border:1px solid #e2e8f0;";
  box.innerHTML='<div style="background:'+COLOR+';color:#fff;padding:14px 16px;font-weight:700;font-size:14px;display:flex;justify-content:space-between;align-items:center;"><span>'+TITLE+'</span><span id="crm-wc-x" style="cursor:pointer;font-size:18px;">×</span></div><div id="crm-wc-msgs" style="flex:1;overflow-y:auto;padding:12px;background:#f8fafc;display:flex;flex-direction:column;gap:8px;font-size:13px;"></div><form id="crm-wc-form" style="display:flex;gap:6px;padding:10px;border-top:1px solid #e2e8f0;background:#fff;"><input id="crm-wc-inp" placeholder="Tulis pesan..." style="flex:1;padding:8px 12px;border:1px solid #cbd5e1;border-radius:10px;font-size:13px;outline:none;"/><button type="submit" style="background:'+COLOR+';color:#fff;border:none;border-radius:10px;padding:8px 14px;font-weight:600;font-size:13px;cursor:pointer;">Kirim</button></form>';
  document.body.appendChild(btn);document.body.appendChild(box);
  var msgsEl=box.querySelector("#crm-wc-msgs"),inp=box.querySelector("#crm-wc-inp"),form=box.querySelector("#crm-wc-form");
  function render(list){msgsEl.innerHTML="";if(!list.length){var g=document.createElement("div");g.style.cssText="background:#fff;border:1px solid #e2e8f0;padding:10px 12px;border-radius:12px;align-self:flex-start;max-width:82%;color:#1e293b;";g.textContent=GREETING;msgsEl.appendChild(g);}list.forEach(function(m){var d=document.createElement("div");var isOut=m.direction==="outbound";d.style.cssText="padding:9px 12px;border-radius:12px;max-width:82%;white-space:pre-wrap;word-break:break-word;"+(isOut?"background:#fff;border:1px solid #e2e8f0;align-self:flex-start;color:#0f172a;":"background:"+COLOR+";color:#fff;align-self:flex-end;");d.textContent=m.content||"";msgsEl.appendChild(d);});msgsEl.scrollTop=msgsEl.scrollHeight;}
  function load(){fetch(API+"/messages?key="+encodeURIComponent(KEY)+"&visitorId="+encodeURIComponent(vid)).then(function(r){return r.json();}).then(function(d){if(Array.isArray(d))render(d);}).catch(function(){});}
  btn.onclick=function(){box.style.display=box.style.display==="none"?"flex":"none";if(box.style.display==="flex")load();};
  box.querySelector("#crm-wc-x").onclick=function(){box.style.display="none";};
  form.onsubmit=function(e){e.preventDefault();var t=inp.value.trim();if(!t)return;inp.value="";fetch(API+"/messages",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({key:KEY,visitorId:vid,text:t})}).then(function(){load();});};
  setInterval(function(){if(box.style.display==="flex")load();},5000);
})();`;
  }
}
