export default {
  name: 'remind',
  description: 'Schedule a channel announcement, recurring reminder, or personal DM reminder.',
  aliases: ['reminder', 'schedule', 'remindme'],
  usage: '!remind <10m|2h|1d> <message>  •  !remind list  •  !remind cancel <id>',
  category: 'community',
  slashOptions: [
    {
      name: 'time',
      description: 'When to send (e.g. 5m, 30m, 2h, 1d) — or type "list" / "cancel"',
      type: 'string',
      required: true,
    },
    {
      name: 'message',
      description: 'Reminder or scheduled announcement text (or reminder ID when cancelling)',
      type: 'string',
      required: false,
    },
    {
      name: 'where',
      description: 'Send to Discord channel (default) or private DM',
      type: 'string',
      required: false,
      choices: [
        { name: 'Discord Channel (default)', value: 'channel' },
        { name: 'Private DM', value: 'dm' },
      ],
    },
    {
      name: 'channel',
      description: 'Optional target channel (defaults to current channel)',
      type: 'channel',
      required: false,
    },
    {
      name: 'repeat',
      description: 'Optional repeat interval in minutes (e.g. 60 = hourly, 1440 = daily) [Admin]',
      type: 'integer',
      required: false,
    },
    {
      name: 'title',
      description: 'Optional custom embed title',
      type: 'string',
      required: false,
    },
  ],
  async execute(ctx) {
    const rawTime = (ctx.interaction?.options?.getString('time') || ctx.args[0] || '').trim();
    const lowerTime = rawTime.toLowerCase();

    if (lowerTime === 'list') {
      const list = ctx.extras.listReminders(
        ctx.isAdmin || ctx.hasManageGuild ? undefined : ctx.authorId
      );
      const active = list.filter((r) => r.enabled);
      if (active.length === 0) {
        await ctx.reply('No active reminders or scheduled announcements.');
        return;
      }
      const lines = active.slice(0, 15).map((r) => {
        const ts = Math.floor(new Date(r.next_run_at).getTime() / 1000);
        const dest = r.target_type === 'dm' ? 'DM' : `<#${r.channel_id}>`;
        const rep = r.interval_minutes > 0 ? ` · repeats every ${r.interval_minutes}m` : '';
        return `• **\`${r.id}\`** → ${dest} (<t:${ts}:R>${rep})\n  ${r.message.slice(0, 90)}${r.message.length > 90 ? '...' : ''}`;
      });
      await ctx.reply({
        embeds: [
          {
            color: 0xf59e0b,
            title: `⏰ Active Reminders & Schedules (${active.length})`,
            description: lines.join('\n'),
            footer: { text: 'Cancel anytime with /remind time:cancel message:<id>' },
          },
        ],
      });
      return;
    }

    if (lowerTime === 'cancel' || lowerTime === 'delete' || lowerTime === 'remove') {
      const targetId = (ctx.interaction?.options?.getString('message') || ctx.args[1] || '').trim();
      if (!targetId) {
        await ctx.reply('Please provide the reminder ID to cancel. Check IDs with `/remind time:list`.');
        return;
      }
      const ok = ctx.extras.deleteReminder(targetId);
      await ctx.reply(
        ok ? `🗑️ Cancelled reminder **\`${targetId}\`**.` : `Could not find reminder **\`${targetId}\`**.`
      );
      return;
    }

    const delayMs = ctx.extras.parseDuration(rawTime);
    if (!delayMs) {
      await ctx.reply(
        'Invalid time format! Try **`10m`**, **`2h`**, **`1d`**, or **`1h30m`** (min 10s). Example: `/remind time:30m message:Meeting starts now!`'
      );
      return;
    }

    const msgText = (
      ctx.interaction?.options?.getString('message') ||
      ctx.args.slice(1).join(' ')
    ).trim();
    if (!msgText) {
      await ctx.reply('Please include a reminder message! Example: `/remind time:15m message:Check giveaway winners`');
      return;
    }

    const whereOpt = ctx.interaction?.options?.getString('where') || (ctx.guildId ? 'channel' : 'dm');
    const pickedChannel = ctx.interaction?.options?.getChannel('channel');
    const targetChannelId = pickedChannel?.id || ctx.channelId;
    const repeatMins = ctx.interaction?.options?.getInteger('repeat') || 0;
    const title = ctx.interaction?.options?.getString('title') || '';

    if (repeatMins > 0 && !ctx.isAdmin && !ctx.hasManageGuild) {
      await ctx.reply('Only server admins can create recurring scheduled announcements.');
      return;
    }

    const created = ctx.extras.createReminder({
      guild_id: ctx.guildId || '',
      channel_id: whereOpt === 'channel' ? targetChannelId : '',
      user_id: ctx.authorId,
      user_tag: ctx.authorTag,
      target_type: whereOpt === 'dm' ? 'dm' : 'channel',
      title,
      message: msgText,
      delay_ms: delayMs,
      interval_minutes: repeatMins,
    });

    const ts = Math.floor(new Date(created.next_run_at).getTime() / 1000);
    const destText = created.target_type === 'dm' ? 'your **DMs**' : `<#${created.channel_id}>`;
    const repeatText = created.interval_minutes > 0 ? ` *(repeats every ${created.interval_minutes} min)*` : '';

    await ctx.reply(
      `⏰ Scheduled! I will post in ${destText} <t:${ts}:R> (<t:${ts}:f>)${repeatText}.\nID: **\`${created.id}\`**`
    );
  },
};
